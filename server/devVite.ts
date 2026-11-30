import type { Express, Request, Response, NextFunction } from 'express';

export async function attachDevViteMiddleware(app: Express): Promise<void> {
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: {
      middlewareMode: true,
      hmr: false,
      ws: false,
      watch: null
    },
    appType: 'spa'
  });

  // Prevent /@vite/client from dialing an unavailable :24678 HMR WebSocket
  // in middlewareMode while keeping CSS style injection and Vite exports intact.
  app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await vite.transformRequest('/@vite/client');
      if (!result?.code) return next();
      const safeCode = result.code
        .replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */'
        )
        .replace(
          /else throw new SendBeforeConnectError\(["']send was called before connect["']\);?/,
          'else return;'
        );
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.send(safeCode);
    } catch {
      return next();
    }
  });

  app.use(vite.middlewares);
}
