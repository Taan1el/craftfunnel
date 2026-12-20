// Errors from browser storage, kept in their own file so screens can recognise them without importing the
// storage code itself.

export const QUOTA_MESSAGE = 'Browser storage is full, so this change was not saved. Export a backup, free up space by clearing other site data or files, then try again. What is on screen is unchanged.';
export const WRITE_MESSAGE = 'Browser storage could not save this change. Export a backup, free up disk space if it is nearly full, then try again. What is on screen is unchanged.';

// IndexedDB failures are DOMExceptions, which carry a numeric code that errors made by this app do not.
export function isDomException(error: unknown): error is { name: string; code: number; message: string } {
  return typeof error === 'object' && error !== null && 'name' in error && typeof (error as { code?: unknown }).code === 'number';
}

export function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014;
}

/** A write to browser storage failed. The data the person entered is still in memory. */
export class StorageWriteError extends Error {
  readonly quota: boolean;

  constructor(cause: unknown) {
    const quota = isQuotaError(cause);
    super(quota ? QUOTA_MESSAGE : WRITE_MESSAGE, { cause });
    this.name = 'StorageWriteError';
    this.quota = quota;
  }
}

/** Another tab holds an older version of the database open and has not let go. */
export class StorageBlockedError extends Error {
  constructor() {
    super('Browser storage cannot update while another CraftFunnel tab is open. Close the other tabs, then reload this one.');
    this.name = 'StorageBlockedError';
  }
}

export function asWriteFailure(error: unknown): unknown {
  return error instanceof StorageWriteError || !isDomException(error) ? error : new StorageWriteError(error);
}
