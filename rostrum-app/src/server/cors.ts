// =====================================================================
// The Rostrum · src/server/cors.ts
// CORS for the native (Capacitor) apps. On the website every function
// call is same-origin, so nothing here changes web behavior. Inside the
// app shell the WebView origin is capacitor://localhost (iOS) or
// https://localhost (Android) — cross-origin — so browsers refuse the
// response unless these headers are present. Only the app-shell and
// local-dev origins are allowed; any other origin gets no CORS grant.
// =====================================================================
import type { Handler } from '@netlify/functions';

const ALLOWED_ORIGINS = new Set([
  'capacitor://localhost',   // iOS app shell
  'https://localhost',       // Android app shell
  'http://localhost:5173',   // vite dev
  'http://localhost:4173',   // vite preview
]);

export function corsHeaders(origin: string | null | undefined): Record<string, string> {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-max-age': '86400',
    'vary': 'Origin',
  };
}

/** Wrap a v1 handler: answers the OPTIONS preflight and stamps CORS
 *  headers (for allowed origins) onto every response, success or error. */
export function withCors(base: Handler): Handler {
  return async (event, context) => {
    const cors = corsHeaders(event.headers?.origin ?? (event.headers as any)?.Origin);
    if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
    const res = await base(event, context);
    if (!res) return res as any;
    return { ...res, headers: { ...(res.headers ?? {}), ...cors } };
  };
}
