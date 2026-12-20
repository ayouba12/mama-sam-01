import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server.ts';

function normalizeApiRequestUrl(
  req: IncomingMessage & { query?: Record<string, string | string[]>; originalUrl?: string }
): void {
  const rawUrl = req.url || '/';
  const qIndex = rawUrl.indexOf('?');
  const rawPath = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
  const rawSearch = qIndex >= 0 ? rawUrl.slice(qIndex + 1) : '';
  const searchParams = new URLSearchParams(rawSearch);

  // Extract explicit __path added by Vercel rewrite (/api/(.*) -> /api/index?__path=/$1)
  const rewrittenPathParam = searchParams.get('__path');
  if (rewrittenPathParam !== null) {
    searchParams.delete('__path');
  }

  // If req.url was already preserved as /api/something (not /api/index), just strip __path
  if (rawPath.startsWith('/api/') && rawPath !== '/api/index') {
    const cleanSearch = searchParams.toString();
    req.url = cleanSearch ? `${rawPath}?${cleanSearch}` : rawPath;
    return;
  }

  if (rewrittenPathParam && rewrittenPathParam.trim()) {
    const trimmed = rewrittenPathParam.trim().replace(/^\/+/, '');
    const cleanSearch = searchParams.toString();
    if (trimmed === 'sitemap.xml' || trimmed === 'robots.txt') {
      req.url = cleanSearch ? `/${trimmed}?${cleanSearch}` : `/${trimmed}`;
      return;
    }
    const targetPath = trimmed.startsWith('api/') ? `/${trimmed}` : `/api/${trimmed}`;
    req.url = cleanSearch ? `${targetPath}?${cleanSearch}` : targetPath;
    return;
  }

  // Fallback to Vercel route array/headers if available
  const routeParam = req.query?.route;
  const segments = Array.isArray(routeParam)
    ? routeParam
    : typeof routeParam === 'string' && routeParam.length > 0
    ? [routeParam]
    : [];

  if (segments.length > 0) {
    searchParams.delete('route');
    const targetPath = `/api/${segments.map(s => encodeURIComponent(decodeURIComponent(String(s)))).join('/')}`;
    const cleanSearch = searchParams.toString();
    req.url = cleanSearch ? `${targetPath}?${cleanSearch}` : targetPath;
    return;
  }

  if (!rawPath.startsWith('/api')) {
    const targetPath = rawPath.startsWith('/') ? `/api${rawPath}` : `/api/${rawPath}`;
    const cleanSearch = searchParams.toString();
    req.url = cleanSearch ? `${targetPath}?${cleanSearch}` : targetPath;
  }
}

export default async function handler(
  req: IncomingMessage & { query?: Record<string, string | string[]> },
  res: ServerResponse
): Promise<void> {
  try {
    normalizeApiRequestUrl(req);
    await new Promise<void>((resolve, reject) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      res.once('error', reject);
      (app as any)(req, res, (err?: any) => {
        if (err) reject(err);
        else resolve();
      });
    });
  } catch (err: any) {
    console.error('Serverless API handler error:', err?.message || err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Errore interno del servizio API.' }));
    }
  }
}
