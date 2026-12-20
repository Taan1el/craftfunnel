import { createApp } from './app.js';
import { loadConfig } from './lib/config.js';
import { createLogger } from './lib/logger.js';
import { createShutdown } from './lib/shutdown.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);

const { app, db, lifecycle } = createApp(config.dbPath, true, { config, logger });

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, node: process.version }, 'server listening');
});

const shutdown = createShutdown({
  server,
  markNotReady: () => lifecycle.beginShutdown(),
  closeDatabase: () => db.close(),
  logger,
  exit: (code) => process.exit(code),
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
