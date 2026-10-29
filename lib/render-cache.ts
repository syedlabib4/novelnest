const caches = new WeakMap<object, Map<string, HTMLCanvasElement>>();
export function cachedCanvas(document: object, key: string) {
  const cache = caches.get(document), value = cache?.get(key);
  if (value) { cache!.delete(key); cache!.set(key, value); }
  return value;
}
export function rememberCanvas(document: object, key: string, canvas: HTMLCanvasElement) {
  const bytes = (element: HTMLCanvasElement) => element.width * element.height * 4;
  if (bytes(canvas) > 48 * 1024 * 1024) return;
  const cache = caches.get(document) ?? new Map<string, HTMLCanvasElement>(); caches.set(document, cache);
  cache.delete(key); cache.set(key, canvas);
  while (cache.size > 3 || [...cache.values()].reduce((sum, item) => sum + bytes(item), 0) > 48 * 1024 * 1024) cache.delete(cache.keys().next().value!);
}
