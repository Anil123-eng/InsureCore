/* eslint-disable no-console */
/**
 * Post-deployment smoke test. It exercises the public contract only and exits
 * non-zero on the first failure, so CI/CD can block a bad release.
 *
 * Usage: API_URL=https://localhost/api/v1 SMOKE_EMAIL=admin@insurecore.test \
 *        SMOKE_PASSWORD='InsureCore!2026' npm run smoke
 */
const base = (process.env.API_URL ?? 'http://localhost:4006/api/v1').replace(/\/$/, '');
const email = process.env.SMOKE_EMAIL ?? 'admin@insurecore.test';
const password = process.env.SMOKE_PASSWORD ?? 'InsureCore!2026';

interface Envelope<T> {
  data: T;
  error?: { code: string; message: string };
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${base}${path}`, init);
  const text = await response.text();
  let body: Envelope<T> | null = null;
  try {
    body = text ? (JSON.parse(text) as Envelope<T>) : null;
  } catch {
    throw new Error(`${path} returned non-JSON (${response.status}): ${text.slice(0, 120)}`);
  }
  if (!response.ok || !body) {
    throw new Error(`${path} failed with ${response.status}: ${body?.error?.message ?? text.slice(0, 120)}`);
  }
  return body.data;
}

async function main(): Promise<void> {
  const started = Date.now();
  const health = await call<{ status: string; checks: Record<string, { status: string }> }>('/health/ready');
  if (health.status !== 'ok') throw new Error(`Readiness is ${health.status}`);
  console.log(`✓ readiness: ${Object.entries(health.checks).map(([key, value]) => `${key}=${value.status}`).join(', ')}`);

  const session = await call<{ accessToken: string; user: { role: string } }>('/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (session.user.role !== 'admin') throw new Error('Smoke account is not an administrator');
  const auth = { authorization: `Bearer ${session.accessToken}` };
  console.log('✓ login: admin session issued');

  const products = await call<Array<{ code: string }>>('/products?pageSize=50', { headers: auth });
  if (!products.some((product) => product.code === 'MOTOR-STD')) throw new Error('Motor product missing');
  console.log(`✓ catalogue: ${products.length} products`);

  const dashboard = await call<{ cards: unknown[] }>('/dashboard', { headers: auth });
  if (!Array.isArray(dashboard.cards) || dashboard.cards.length === 0) throw new Error('Dashboard is empty');
  console.log(`✓ dashboard: ${dashboard.cards.length} cards`);

  const audit = await call<{ valid: boolean; checked: number }>('/admin/audit/verify', { headers: auth });
  if (!audit.valid) throw new Error('Audit hash chain is broken');
  console.log(`✓ audit chain: ${audit.checked} entries verified`);

  const openapi = await fetch(`${base.replace(/\/api\/v1$/, '')}/openapi.json`);
  if (!openapi.ok) throw new Error(`OpenAPI document is unavailable (${openapi.status})`);
  console.log('✓ OpenAPI document served');

  console.log(`Smoke test passed in ${Date.now() - started}ms`);
}

main().catch((error) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
