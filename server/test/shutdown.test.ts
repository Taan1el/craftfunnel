import { describe, it, expect, vi, afterEach } from 'vitest';
import { createShutdown } from '../src/lib/shutdown.js';

function fakeServer() {
  let onClose: ((error?: Error) => void) | undefined;
  return {
    close: vi.fn((callback?: (error?: Error) => void) => { onClose = callback; }),
    closeIdleConnections: vi.fn(),
    closeAllConnections: vi.fn(),
    finish: (error?: Error) => onClose?.(error),
  };
}

const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

afterEach(() => vi.useRealTimers());

describe('createShutdown', () => {
  it('marks not ready, closes the server and idle connections, then the database, then exits 0', () => {
    const order: string[] = [];
    const server = fakeServer();
    server.close.mockImplementation((callback) => { order.push('server.close'); (server as { cb?: unknown }).cb = callback; });
    const exit = vi.fn((code: number) => { order.push(`exit ${code}`); });
    const shutdown = createShutdown({
      server,
      markNotReady: () => order.push('not ready'),
      closeDatabase: () => order.push('db.close'),
      logger: logger(),
      exit,
    });

    shutdown('SIGTERM');
    expect(order).toEqual(['not ready', 'server.close']);
    expect(server.closeIdleConnections).toHaveBeenCalledTimes(1);

    (server as unknown as { cb: () => void }).cb();
    expect(order).toEqual(['not ready', 'server.close', 'db.close', 'exit 0']);
  });

  it('runs only once when signals repeat', () => {
    const server = fakeServer();
    const markNotReady = vi.fn();
    const shutdown = createShutdown({ server, markNotReady, closeDatabase: vi.fn(), logger: logger(), exit: vi.fn() });
    shutdown('SIGTERM');
    shutdown('SIGINT');
    expect(markNotReady).toHaveBeenCalledTimes(1);
    expect(server.close).toHaveBeenCalledTimes(1);
  });

  it('forces an exit with code 1 after the timeout when connections never finish', () => {
    vi.useFakeTimers();
    const server = fakeServer();
    const exit = vi.fn();
    const shutdown = createShutdown({ server, markNotReady: vi.fn(), closeDatabase: vi.fn(), logger: logger(), exit, timeoutMs: 10_000 });

    shutdown('SIGTERM');
    vi.advanceTimersByTime(9_999);
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(server.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits non-zero when the database cannot be closed', () => {
    const server = fakeServer();
    const exit = vi.fn();
    const shutdown = createShutdown({
      server,
      markNotReady: vi.fn(),
      closeDatabase: () => { throw new Error('locked'); },
      logger: logger(),
      exit,
    });
    shutdown('SIGINT');
    server.finish();
    expect(exit).toHaveBeenCalledWith(1);
  });
});
