import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server.ts';

function normalizeApiRequestUrl(req: IncomingMessage & { query?: Record<string, string | string[]> }): void {
  const rawUrl = req.url || '/';
  const [rawPath, rawSearch] = rawUrl.split('?');

  // If Vercel invokes api/[...route].ts via catch-all or rewrite, ensure Express sees /api/...
  if (rawPath === '/api/index' || rawPath === '/api' || !rawPath.startsWith('/api')) {
    const searchParams = rawSearch ? new URLSearchParams(rawSearch) : null;
    const urlRouteParams = searchParams ? searchParams.getAll('route').filter(Boolean) : [];
    const routeParam = req.query?.route;
    const segments = Array.isArray(routeParam)
      ? routeParam
      : typeof routeParam === 'string' && routeParam.length > 0
      ? [routeParam]
      : urlRouteParams;

    if (segments.length > 0) {
      const cleanPath = `/api/${segments.map(s => encodeURIComponent(decodeURIComponent(String(s)))).join('/')}`;
      if (searchParams) searchParams.delete('route');
      const remainingSearch = searchParams ? searchParams.toString() : '';
      req.url = remainingSearch ? `${cleanPath}?${remainingSearch}` : cleanPath;
    } else if (!rawPath.startsWith('/api')) {
      const normalized = rawPath.startsWith('/') ? `/api${rawPath}` : `/api/${rawPath}`;
      req.url = rawSearch ? `${normalized}?${rawSearch}` : normalized;
    }
  }
}

export default async function apiHandler(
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
