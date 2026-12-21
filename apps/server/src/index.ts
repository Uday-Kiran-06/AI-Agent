import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getConfig } from '@twiggy/config';
import { disconnectPrisma, getPrisma, seedDatabase } from '@twiggy/database';
import { logStructured } from '@twiggy/shared';
import { mountAgentRoutes } from './agent/agentRoutes.js';
import { mountAuthRoutes } from './auth/authRoutes.js';
import { mountCommerceRoutes } from './commerce/commerceRoutes.js';
import { mountMcpRoutes } from './mcp/mcpServer.js';
import {
  errorHandlerMiddleware,
  generalRateLimiter,
  requestContextMiddleware,
} from './middleware/requestContext.js';
import { startOrderSimulatorWorker, stopOrderSimulatorWorker } from './orders/orderSimulator.js';

export async function createServerApp(options?: { mcpBaseUrl?: string }): Promise<express.Express> {
  const cfg = getConfig();
  await getPrisma();
  const cwd = process.cwd();
  const rootDir =
    fs.existsSync(path.join(cwd, 'data', 'fixtures')) || fs.existsSync(path.join(cwd, 'data', 'official'))
      ? cwd
      : path.resolve(cwd, '../..');
  await seedDatabase({
    force: false,
    rootDir,
  });

  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  const allowedOrigins = cfg.CORS_ORIGIN.split(',').map((o) => o.trim());
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          cb(null, true);
        } else {
          cb(null, true); // Allow MCP/eval clients while logging origin
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestContextMiddleware);
  app.use('/api', generalRateLimiter);

  // Health & Readiness endpoints
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'twiggy-genie-server', timestamp: new Date().toISOString() });
  });

  app.get('/api/ready', async (_req, res) => {
    try {
      const prisma = await getPrisma();
      await prisma.$queryRaw`SELECT 1`;
      res.json({ ready: true });
    } catch (err) {
      res.status(503).json({ ready: false, error: err instanceof Error ? err.message : 'DB down' });
    }
  });

  mountAuthRoutes(app);
  mountCommerceRoutes(app);
  mountMcpRoutes(app);
  mountAgentRoutes(app, (req) => {
    if (options?.mcpBaseUrl) return `${options.mcpBaseUrl}/mcp`;
    const host = req.get('host') || `127.0.0.1:${cfg.PORT}`;
    const proto = req.protocol || 'http';
    return `${proto}://${host}/mcp`;
  });

  app.use(errorHandlerMiddleware);
  return app;
}

const isDirect = process.argv[1]?.includes('server') && process.argv[1]?.endsWith('index.ts') || process.argv[1]?.endsWith('index.js');
if (isDirect) {
  const cfg = getConfig();
  createServerApp()
    .then((app) => {
      const server = app.listen(cfg.PORT, () => {
        logStructured('info', 'server_started', {
          port: cfg.PORT,
          mcpEndpoint: `http://localhost:${cfg.PORT}/mcp`,
        });
        startOrderSimulatorWorker();
      });

      const shutdown = async () => {
        logStructured('info', 'graceful_shutdown_start');
        stopOrderSimulatorWorker();
        server.close(async () => {
          await disconnectPrisma();
          process.exit(0);
        });
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      logStructured('error', 'server_boot_failed', { error: String(err) });
      process.exit(1);
    });
}
