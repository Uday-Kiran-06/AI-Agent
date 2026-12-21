import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PrismaClient } from '@prisma/client';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { getConfig } from '@twiggy/config';

let prismaInstance: PrismaClient | null = null;
let pgliteInstance: PGlite | null = null;

export async function getPrisma(): Promise<PrismaClient> {
  if (prismaInstance) return prismaInstance;

  const cfg = getConfig();
  const usePglite =
    cfg.USE_PGLITE === 'true' ||
    cfg.NODE_ENV === 'test' ||
    (!process.env.DATABASE_URL && cfg.NODE_ENV !== 'production');

  if (usePglite) {
    const dataDir = cfg.NODE_ENV === 'test' ? undefined : cfg.PGLITE_DATA_DIR;
    if (dataDir) {
      fs.mkdirSync(path.dirname(dataDir), { recursive: true });
    }
    pgliteInstance = new PGlite(dataDir);
    await pgliteInstance.waitReady;

    // Apply PostgreSQL schema DDL if tables don't exist yet
    const check = await pgliteInstance.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users') AS exists;`
    );
    if (!check.rows[0]?.exists) {
      const migrationPath = path.resolve(
        path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
        '../prisma/migrations/0001_init/migration.sql'
      );
      if (fs.existsSync(migrationPath)) {
        const sql = fs.readFileSync(migrationPath, 'utf-8');
        await pgliteInstance.exec(sql);
      }
    }

    const rawAdapter = new PrismaPGlite(pgliteInstance) as unknown as {
      provider: string;
      adapterName: string;
      queryRaw: (q: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
      executeRaw: (q: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
      startTransaction: () => Promise<{ ok: boolean; value?: Record<string, unknown>; error?: unknown }>;
      getConnectionInfo?: () => Record<string, unknown>;
    };

    const unwrap = <T>(res: { ok: boolean; value?: T; error?: unknown }): T => {
      if (res && typeof res === 'object' && 'ok' in res) {
        if (!res.ok) throw res.error ?? new Error('PGlite adapter error');
        return res.value as T;
      }
      return res as unknown as T;
    };

    const wrapQueryable = (q: {
      queryRaw: (x: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
      executeRaw: (x: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
    }) => ({
      provider: 'postgres',
      adapterName: 'pglite',
      queryRaw: async (params: unknown) => unwrap(await q.queryRaw(params)),
      executeRaw: async (params: unknown) => unwrap(await q.executeRaw(params)),
    });

    const compatAdapter = {
      ...wrapQueryable(rawAdapter),
      getConnectionInfo: () => ({
        ...(rawAdapter.getConnectionInfo ? rawAdapter.getConnectionInfo() : {}),
        supportsRelationJoins: false,
      }),
      executeScript: async (script: string) => {
        await pgliteInstance!.exec(script);
      },
      dispose: async () => {},
      startTransaction: async () => {
        const tx = unwrap(await rawAdapter.startTransaction()) as unknown as {
          queryRaw: (x: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
          executeRaw: (x: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
          commit: () => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
          rollback: () => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
          options: unknown;
        };
        return {
          ...wrapQueryable(tx),
          options: tx.options ?? { usePhantomQuery: false },
          commit: async () => unwrap(await tx.commit()),
          rollback: async () => unwrap(await tx.rollback()),
        };
      },
    };

    const adapterFactory = {
      provider: 'postgres' as const,
      adapterName: 'pglite',
      connect: async () => compatAdapter,
    };
    prismaInstance = new PrismaClient({
      adapter: adapterFactory as unknown as never,
    });
    return prismaInstance;
  }

  prismaInstance = new PrismaClient();
  return prismaInstance;
}

export async function disconnectPrisma() {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
}
