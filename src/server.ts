import { Server } from 'http';
import { createApp } from './app';
import { logger } from './common/logger/logger';
import { env } from './config/env';
import { initializeDatabase, pool } from './config/db';
import { seedProviders } from './modules/provider/provider.seed';

async function bootstrap(): Promise<void> {
  await pool.query('SELECT 1');
  logger.info('Connected to PostgreSQL');

  await initializeDatabase();
  await seedProviders(pool);

  const app = createApp();
  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'HTTP server listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Graceful shutdown initiated');

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr }, 'Error closing HTTP server');
        process.exit(1);
      }

      try {
        await pool.end();
        logger.info('Disconnected from PostgreSQL');
        process.exit(0);
      } catch (dbErr) {
        logger.error({ err: dbErr }, 'Error disconnecting from PostgreSQL');
        process.exit(1);
      }
    });

    // Force exit if graceful shutdown stalls
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void bootstrap().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
