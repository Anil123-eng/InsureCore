/**
 * Must run before any application module is imported. Vitest evaluates
 * `setupFiles` in order, so `env.ts` is listed before `setup.ts`.
 */
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://insurecore:insurecore_dev_password@localhost:5433/insurecore_test';
process.env.REDIS_ENABLED = 'false';
process.env.JOBS_ENABLED = 'false';
process.env.WORKER_INLINE = 'false';
process.env.BCRYPT_ROUNDS = '4';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters';
process.env.PII_ENCRYPTION_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
// Must match the locally running Python analytics service used by integration tests.
process.env.INTERNAL_SERVICE_TOKEN =
  process.env.TEST_INTERNAL_SERVICE_TOKEN ?? 'dev-internal-service-token';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-payment-webhook-secret';
process.env.METRICS_TOKEN = 'test-metrics-token';
process.env.STORAGE_DIR = './storage/test-documents';
process.env.ANALYTICS_URL = process.env.TEST_ANALYTICS_URL ?? 'http://localhost:8100';
process.env.PREMIUM_ENGINE_URL = process.env.TEST_ANALYTICS_URL ?? 'http://localhost:8100';
process.env.NOTIFICATIONS_ENABLED = 'false';
