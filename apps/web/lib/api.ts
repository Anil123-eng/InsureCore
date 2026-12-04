import type { ApiErrorBody, ApiMeta } from '@insurecore/shared';

export interface ApiEnvelope<T> {
  data: T;
  meta: ApiMeta;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(status: number, body: ApiErrorBody | null, fallback: string) {
    super(body?.error.message ?? fallback);
    this.name = 'ApiError';
    this.status = status;
    this.code = body?.error.code ?? 'UNKNOWN';
    this.details = body?.error.details;
    this.requestId = body?.error.requestId;
  }
}

const BASE = '/api/backend';
let accessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function attemptRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const response = await fetch(`${BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
        });
        if (!response.ok) {
          accessToken = null;
          return false;
        }
        const body = (await response.json()) as ApiEnvelope<{ accessToken: string }>;
        accessToken = body.data.accessToken;
        return true;
      } catch {
        accessToken = null;
        return false;
      } finally {
        // Allow the next 401 to start a fresh refresh after this settles.
        setTimeout(() => {
          refreshPromise = null;
        }, 0);
      }
    })();
  }
  return refreshPromise;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
): Promise<ApiEnvelope<T>> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  if (method !== 'GET' && method !== 'HEAD' && !headers.has('idempotency-key')) {
    headers.set('idempotency-key', newIdempotencyKey());
  }

  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && allowRefresh && !path.startsWith('/auth/')) {
    const refreshed = await attemptRefresh();
    if (refreshed) return request<T>(path, init, false);
  }

  if (response.status === 204) {
    return { data: undefined as T, meta: { requestId: response.headers.get('x-request-id') ?? '' } };
  }

  const contentType = response.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    throw new ApiError(
      response.status,
      body as ApiErrorBody | null,
      `Request failed with status ${response.status}`,
    );
  }
  return body as ApiEnvelope<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? '{}' : JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  refresh: attemptRefresh,
  download: async (documentId: string): Promise<Blob> => {
    const headers = new Headers();
    if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
    let response = await fetch(`${BASE}/documents/${documentId}/content`, { headers, credentials: 'include' });
    if (response.status === 401 && (await attemptRefresh())) {
      const retryHeaders = new Headers();
      if (accessToken) retryHeaders.set('authorization', `Bearer ${accessToken}`);
      response = await fetch(`${BASE}/documents/${documentId}/content`, { headers: retryHeaders, credentials: 'include' });
    }
    if (!response.ok) throw new ApiError(response.status, null, 'Download failed');
    return response.blob();
  },
  upload: async <T>(path: string, formData: FormData): Promise<ApiEnvelope<T>> => {
    const headers = new Headers();
    if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
    const response = await fetch(`${BASE}${path}`, {
      method: 'POST',
      body: formData,
      headers,
      credentials: 'include',
    });
    if (response.status === 401 && (await attemptRefresh())) {
      return api.upload<T>(path, formData);
    }
    const body = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : null;
    if (!response.ok) {
      throw new ApiError(response.status, body as ApiErrorBody | null, 'Upload failed');
    }
    return body as ApiEnvelope<T>;
  },
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (Array.isArray(error.details)) {
      const first = error.details[0] as { message?: string } | undefined;
      if (first?.message) return `${error.message}: ${first.message}`;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function queryString(values: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}
