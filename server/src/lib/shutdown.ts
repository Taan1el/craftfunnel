import type { Logger } from 'pino';

interface ClosableServer {
  close(callback?: (error?: Error) => void): unknown;
  closeIdleConnections?(): void;
  closeAllConnections?(): void;
}

export interface ShutdownDeps {
  server: ClosableServer;
  markNotReady: () => void;
  closeDatabase: () => void;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  exit: (code: number) => void;
  timeoutMs?: number;
}

/**
 * Returns the handler for SIGTERM and SIGINT. It reports not ready first so the load balancer stops sending
 * traffic, stops accepting connections, closes idle keep-alive sockets, closes the database once in-flight
 * requests finish, and forces an exit if that takes longer than the timeout.
 */
export function createShutdown({ server, markNotReady, closeDatabase, logger, exit, timeoutMs = 10_000 }: ShutdownDeps) {
  let started = false;
  return function shutdown(signal: string): void {
    if (started) return;
    started = true;
    markNotReady();
    logger.info({ signal }, 'shutdown started');

    const timer = setTimeout(() => {
      logger.error({ timeoutMs }, 'shutdown timed out, closing remaining connections');
      server.closeAllConnections?.();
      exit(1);
    }, timeoutMs);
    timer.unref?.();

    server.close((error) => {
      clearTimeout(timer);
      let code = error ? 1 : 0;
      if (error) logger.error({ errMessage: error.message }, 'http server close failed');
      try {
        closeDatabase();
      } catch (closeError) {
        code = 1;
        logger.error({ errMessage: (closeError as Error).message }, 'database close failed');
      }
      logger.info({ code }, 'shutdown complete');
      exit(code);
    });
    server.closeIdleConnections?.();
  };
}
