/**
 * Ask the browser to exempt this origin's storage from automatic eviction (navigator.storage.persist).
 * Safari may evict script-written storage of sites not opened for a while; a Home-Screen web app is
 * usually granted persistence. Resolves true when storage is (or becomes) persistent; never throws.
 */
interface StorageManagerLike {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}
interface NavigatorLike { storage?: StorageManagerLike }

let pending: Promise<boolean> | null = null;

async function request(nav: NavigatorLike | undefined): Promise<boolean> {
  const storage = nav?.storage;
  if (!storage || typeof storage.persist !== 'function') return false;
  try {
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
    return (await storage.persist()) === true;
  } catch {
    return false;
  }
}

/**
 * Request persistent storage once per page (repeat calls share the first result). Pass `nav` to use
 * a specific navigator (tests); that bypasses the shared result.
 */
export function requestPersistentStorage(nav?: NavigatorLike): Promise<boolean> {
  if (nav) return request(nav);
  if (!pending) pending = request((globalThis as { navigator?: NavigatorLike }).navigator);
  return pending;
}
