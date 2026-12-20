export type PersistResult = 'granted' | 'denied' | 'unsupported';

/** Asks the browser to keep this site's data when space runs low. Feature-detected; never throws. */
export async function requestPersistence(storage: Pick<StorageManager, 'persist' | 'persisted'> | undefined = typeof navigator === 'undefined' ? undefined : navigator.storage): Promise<PersistResult> {
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';
  try {
    if (typeof storage.persisted === 'function' && await storage.persisted()) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function persistenceMessage(result: PersistResult): string {
  if (result === 'granted') return 'Persistent storage is on: the browser will not clear this data to free space.';
  if (result === 'denied') return 'Persistent storage was not granted: the browser may clear this data when space runs low. Keep a backup.';
  return '';
}
