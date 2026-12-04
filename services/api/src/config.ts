import 'dotenv/config';
import { z } from 'zod';

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4006),
  API_BASE_PATH: z.string().startsWith('/').default('/api/v1'),
  PUBLIC_API_URL: z.string().url().default('http://localhost:4006'),
  WEB_ORIGIN: z.string().default('http://localhost:3006'),
  TRUST_PROXY: z.string().default('loopback'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://insurecore:insurecore_dev_password@localhost:5433/insurecore'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
  DB_SSL: z.string().default('false'),

  REDIS_URL: z.string().default('redis://localhost:6382'),
  REDIS_ENABLED: z.string().default('true'),

  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-please-change-32chars!!'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-please-change-32chars!'),
  JWT_ISSUER: z.string().default('insurecore-api'),
  JWT_AUDIENCE: z.string().default('insurecore-web'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z.string().default('false'),
  COOKIE_DOMAIN: z.string().optional(),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  PII_ENCRYPTION_KEY: z.string().min(16).default('dev-pii-key-please-change-32-bytes!!'),

  ANALYTICS_URL: z.string().url().default('http://localhost:8004'),
  PREMIUM_ENGINE_URL: z.string().url().default('http://localhost:8004'),
  ANALYTICS_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(2500),
  ANALYTICS_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  INTERNAL_SERVICE_TOKEN: z.string().min(8).default('dev-internal-service-token'),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./storage/documents'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(100 * 1024 * 1024).default(10 * 1024 * 1024),
  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('insurecore-documents'),
  S3_ACCESS_KEY: z.string().default('insurecore'),
  S3_SECRET_KEY: z.string().default('insurecore_dev_secret'),
  S3_FORCE_PATH_STYLE: z.string().default('true'),

  PAYMENT_PROVIDER: z.enum(['mock']).default('mock'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-payment-webhook-secret'),
  IDENTITY_PROVIDER: z.enum(['mock']).default('mock'),
  NOTIFICATIONS_ENABLED: z.string().default('false'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_FROM: z.string().default('no-reply@insurecore.test'),
  SMS_PROVIDER: z.enum(['mock']).default('mock'),

  JOBS_ENABLED: z.string().default('true'),
  WORKER_INLINE: z.string().default('false'),
  OUTBOX_POLL_MS: z.coerce.number().int().min(250).max(60_000).default(2000),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),

  METRICS_TOKEN: z.string().min(8).default('dev-metrics-token'),
  SERVICE_NAME: z.string().default('insurecore-api'),
  SERVICE_VERSION: z.string().default('1.0.0'),
});

const raw = envSchema.parse(process.env);

const isProd = raw.NODE_ENV === 'production';
const isTest = raw.NODE_ENV === 'test';

if (isProd) {
  for (const [name, value] of [
    ['JWT_ACCESS_SECRET', raw.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', raw.JWT_REFRESH_SECRET],
    ['PII_ENCRYPTION_KEY', raw.PII_ENCRYPTION_KEY],
    ['INTERNAL_SERVICE_TOKEN', raw.INTERNAL_SERVICE_TOKEN],
    ['PAYMENT_WEBHOOK_SECRET', raw.PAYMENT_WEBHOOK_SECRET],
  ] as const) {
    if (value.startsWith('dev-') || value.startsWith('change-me') || value.length < 32) {
      throw new Error(`${name} must be a strong, non-default secret in production`);
    }
  }
  if (raw.COOKIE_SECURE !== 'true') {
    throw new Error('COOKIE_SECURE must be true in production');
  }
}

function parseDurationToSeconds(input: string): number {
  const match = /^(\d+)\s*(s|m|h|d)$/i.exec(input.trim());
  if (!match) throw new Error(`Invalid duration: ${input}`);
  const value = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };
  return value * (multipliers[unit ?? 's'] ?? 1);
}

export const config = {
  nodeEnv: raw.NODE_ENV,
  isProd,
  isTest,
  isDev: raw.NODE_ENV === 'development',
  port: raw.PORT,
  apiBasePath: raw.API_BASE_PATH.replace(/\/$/, ''),
  publicApiUrl: raw.PUBLIC_API_URL,
  webOrigin: raw.WEB_ORIGIN,
  corsOrigins: raw.WEB_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean),
  trustProxy: raw.TRUST_PROXY,
  logLevel: raw.LOG_LEVEL,

  databaseUrl: raw.DATABASE_URL,
  dbPoolMax: raw.DB_POOL_MAX,
  dbStatementTimeoutMs: raw.DB_STATEMENT_TIMEOUT_MS,
  dbSsl: envBool('DB_SSL', false),

  redisUrl: raw.REDIS_URL,
  redisEnabled: envBool('REDIS_ENABLED', true),

  jwt: {
    accessSecret: raw.JWT_ACCESS_SECRET,
    refreshSecret: raw.JWT_REFRESH_SECRET,
    issuer: raw.JWT_ISSUER,
    audience: raw.JWT_AUDIENCE,
    accessTtlSeconds: parseDurationToSeconds(raw.ACCESS_TOKEN_TTL),
    refreshTtlDays: raw.REFRESH_TOKEN_TTL_DAYS,
  },
  cookie: {
    name: 'insurecore_rt',
    secure: envBool('COOKIE_SECURE', false),
    domain: raw.COOKIE_DOMAIN || undefined,
  },
  bcryptRounds: raw.BCRYPT_ROUNDS,
  piiKey: raw.PII_ENCRYPTION_KEY,

  analyticsUrl: raw.ANALYTICS_URL,
  premiumEngineUrl: raw.PREMIUM_ENGINE_URL,
  analyticsTimeoutMs: raw.ANALYTICS_TIMEOUT_MS,
  analyticsRetries: raw.ANALYTICS_RETRIES,
  internalServiceToken: raw.INTERNAL_SERVICE_TOKEN,

  storage: {
    driver: raw.STORAGE_DRIVER,
    dir: raw.STORAGE_DIR,
    maxUploadBytes: raw.MAX_UPLOAD_BYTES,
    s3: {
      endpoint: raw.S3_ENDPOINT,
      region: raw.S3_REGION,
      bucket: raw.S3_BUCKET,
      accessKey: raw.S3_ACCESS_KEY,
      secretKey: raw.S3_SECRET_KEY,
      forcePathStyle: envBool('S3_FORCE_PATH_STYLE', true),
    },
  },

  payments: {
    provider: raw.PAYMENT_PROVIDER,
    webhookSecret: raw.PAYMENT_WEBHOOK_SECRET,
  },
  identity: { provider: raw.IDENTITY_PROVIDER },
  notifications: {
    enabled: envBool('NOTIFICATIONS_ENABLED', false),
    smtpHost: raw.SMTP_HOST,
    smtpPort: raw.SMTP_PORT,
    from: raw.SMTP_FROM,
    smsProvider: raw.SMS_PROVIDER,
  },

  jobs: {
    enabled: envBool('JOBS_ENABLED', true),
    workerInline: envBool('WORKER_INLINE', false),
    outboxPollMs: raw.OUTBOX_POLL_MS,
    maxAttempts: raw.JOB_MAX_ATTEMPTS,
  },

  metricsToken: raw.METRICS_TOKEN,
  serviceName: raw.SERVICE_NAME,
  version: raw.SERVICE_VERSION,
} as const;

export type Config = typeof config;
