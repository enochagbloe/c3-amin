// Memory only: never persist private API responses to browser storage or a shared server cache.
type Entry = { value?: unknown; at: number; promise?: Promise<unknown> };
const entries = new Map<string, Entry>();
let scope = "", revision = 0;
export function getPrivateCacheScope() { return scope; }
export function setPrivateCacheScope(next: string) { if (scope !== next) { clearPrivateCache(); scope = next; } }
export function clearPrivateCache() { entries.clear(); revision++; }
export function peekPrivateCache<T>(url: string, expectedScope?: string): T | null { if(expectedScope !== undefined && expectedScope !== scope) return null; const item = entries.get(scope + ":" + url); return item?.value !== undefined && Date.now() - item.at < 30000 ? item.value as T : null; }
export async function readPrivateCache<T>(url: string, loader: () => Promise<T>, fresh = false): Promise<T> {
 if (!scope) return loader();
 const key = scope + ":" + url; const existing = entries.get(key);
 if (existing?.promise) return existing.promise as Promise<T>;
 if (!fresh && existing?.value !== undefined && Date.now() - existing.at < 10000) return existing.value as T;
 const version = revision, owner = scope; const item: Entry = { value: existing?.value, at: existing?.at ?? 0 };
 const promise = loader().then(value => { if (owner !== scope) throw new DOMException("Account changed", "AbortError"); if (version !== revision || entries.get(key) !== item) return readPrivateCache(url,loader,true); item.value = value; item.at = Date.now(); item.promise = undefined; return value; }).catch(error => { if(entries.get(key) === item) entries.delete(key); throw error; });
 item.promise = promise; entries.set(key,item);
 if(entries.size > 80) { const oldest=[...entries.keys()].find(candidate => candidate !== key && !entries.get(candidate)?.promise); if(oldest) entries.delete(oldest); }
 return promise;
}
