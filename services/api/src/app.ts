import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { config } from './config.js';
import { httpLogger } from './lib/logger.js';
import { metricsHandler, metricsMiddleware } from './lib/metrics.js';
import { NotFoundError } from './lib/errors.js';
import { requestContext } from './middleware/requestContext.js';
import { errorHandler } from './middleware/errorHandler.js';
import { loadOpenApiSpec } from './openapi/spec.js';
import { authRouter } from './modules/auth/routes.js';
import { productsRouter, ratingRulesRouter } from './modules/products/routes.js';
import { customersRouter } from './modules/customers/routes.js';
import { quotesRouter } from './modules/quotes/routes.js';
import {
  endorsementsRouter,
  policiesRouter,
  renewalsRouter,
} from './modules/policies/routes.js';
import { appealsRouter, claimsRouter } from './modules/claims/routes.js';
import { documentsRouter } from './modules/documents/routes.js';
import { settlementsRouter } from './modules/settlements/routes.js';
import { integrationsRouter, paymentWebhookHandler } from './modules/integrations/routes.js';
import { adminRouter } from './modules/admin/routes.js';
import { dashboardRouter } from './modules/dashboard/routes.js';
import { healthRouter } from './modules/health/routes.js';

/**
 * Builds the Express application without binding a port so tests can drive it
 * with Supertest. Every asynchronous handler is wrapped by Express 5's native
 * promise rejection handling, and the single error middleware normalises
 * PostgreSQL, Zod and application errors into the documented envelope.
 */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(requestContext);
  app.use(httpLogger);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: config.isProd
        ? undefined
        : {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", "'unsafe-inline'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:'],
            },
          },
    }),
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin is not allowed by CORS'));
      },
      credentials: true,
      allowedHeaders: ['content-type', 'authorization', 'idempotency-key', 'x-request-id', 'x-insurecore-signature', 'x-insurecore-timestamp'],
      exposedHeaders: ['x-request-id', 'idempotent-replayed', 'retry-after'],
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buffer) => {
        (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(metricsMiddleware);

  // Lightweight operational endpoints (no authentication, no PII).
  app.get('/healthz', (_req, res) => res.json({ status: 'ok', service: config.serviceName, version: config.version }));
  app.get('/readyz', (_req, res) => res.redirect(307, `${config.apiBasePath}/health/ready`));
  app.get('/metrics', metricsHandler);
  app.use('/health', healthRouter);

  const spec = loadOpenApiSpec();
  app.get('/openapi.json', (_req, res) => res.json(spec));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'InsureCore API' }));

  // Signed provider webhook: authenticated by HMAC, never by a user session.
  app.post('/webhooks/payments', paymentWebhookHandler);

  const api = express.Router();
  api.use('/health', healthRouter);
  api.use('/auth', authRouter);
  api.use('/products', productsRouter);
  api.use('/rating-rules', ratingRulesRouter);
  api.use('/customers', customersRouter);
  api.use('/quotes', quotesRouter);
  api.use('/policies', policiesRouter);
  api.use('/endorsements', endorsementsRouter);
  api.use('/renewals', renewalsRouter);
  api.use('/claims', claimsRouter);
  api.use('/appeals', appealsRouter);
  api.use('/settlements', settlementsRouter);
  api.use('/integrations', integrationsRouter);
  api.use('/admin', adminRouter);
  api.use('/dashboard', dashboardRouter);
  // Document routes own /claims/:id/documents, /policies/:id/documents and
  // /documents/:id/*; mount last so the more specific routers match first.
  api.use('/', documentsRouter);
  app.use(config.apiBasePath, api);

  app.use((req: Request, _res: Response, next: NextFunction) => {
    next(new NotFoundError(`Route ${req.method} ${req.path}`));
  });
  app.use(errorHandler);

  return app;
}

export const app = createApp();
