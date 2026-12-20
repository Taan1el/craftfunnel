import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Workspace = typeof import('./workspace');
type Errors = typeof import('./storageErrors');
let storage: Workspace;
let errors: Errors;
interface WriteError { quota: boolean; message: string }

beforeEach(async () => {
  // A fresh database and a fresh copy of the module, so no test sees another's connection.
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  storage = await import('./workspace');
  errors = await import('./storageErrors');
});
afterEach(() => vi.restoreAllMocks());

const quotaFailure = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');

describe('storage write failures', () => {
  it('turns a quota error into a message about exporting a backup and freeing space, and keeps what was saved', async () => {
    await storage.saveWorkspace({ events: ['saved earlier'] });
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw quotaFailure(); });

    const failure = await storage.saveWorkspace({ events: ['too big'] }).catch((error: unknown) => error);

    expect(put).toHaveBeenCalled();
    expect(failure).toBeInstanceOf(errors.StorageWriteError);
    expect((failure as WriteError).quota).toBe(true);
    expect((failure as WriteError).message).toContain('Export a backup');
    expect((failure as WriteError).message).toContain('free up space');
    expect((await storage.loadWorkspaceSnapshot()).data).toEqual({ events: ['saved earlier'] });
    // And storage still works afterwards.
    await expect(storage.saveWorkspace({ events: ['fits now'] })).resolves.toBeGreaterThan(0);
  });

  it('gives any other write failure the same advice without claiming the disk is full', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new DOMException('not cloneable', 'DataCloneError'); });
    const failure = await storage.saveWorkspace({ events: [] }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(errors.StorageWriteError);
    expect((failure as WriteError).quota).toBe(false);
    expect((failure as WriteError).message).toContain('Export a backup');
    expect((failure as WriteError).message).not.toContain('is full');
  });

  it('wraps a failed mode save the same way', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw quotaFailure(); });
    await expect(storage.saveMode('workspace')).rejects.toBeInstanceOf(errors.StorageWriteError);
  });

  it('leaves its own conflict and validation errors as they were', async () => {
    const first = await storage.loadWorkspaceSnapshot();
    await storage.saveWorkspace({ a: 1 }, { expectedRevision: first.revision });
    const stale = await storage.saveWorkspace({ b: 1 }, { expectedRevision: first.revision }).catch((error: unknown) => error);
    expect(stale).not.toBeInstanceOf(errors.StorageWriteError);
    expect((stale as Error).message).toContain('another tab');
  });
});

describe('connections between tabs', () => {
  it('closes its connection when another tab asks for a newer database version, so that tab is not blocked', async () => {
    await storage.loadMode();
    const upgrade = await new Promise<number>((resolve, reject) => {
      const request = indexedDB.open('craftfunnel-local', 2);
      request.onblocked = () => reject(new Error('the upgrade was blocked'));
      request.onsuccess = () => { const version = request.result.version; request.result.close(); resolve(version); };
      request.onerror = () => reject(request.error);
    });
    expect(upgrade).toBe(2);
  });

  it('shows a message about closing other tabs when the database is blocked', async () => {
    const request: { onblocked?: () => void } = {};
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { queueMicrotask(() => request.onblocked?.()); return request as unknown as IDBOpenDBRequest; });

    const failure = await storage.loadMode().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(errors.StorageBlockedError);
    expect((failure as Error).message).toContain('Close the other tabs');
  });
});
