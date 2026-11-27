/**
 * Minimal typed synchronous event bus. Handlers run in subscription order, then by priority.
 * Recursion guard: emitting while already `maxDepth` deep drops the event and counts it in `droppedEvents`.
 */
export type Handler<T> = (payload: T) => void;

export class EventBus<M extends { [K in keyof M]: unknown }> {
  private handlers = new Map<keyof M, { fn: Handler<any>; priority: number }[]>();
  private depth = 0;
  droppedEvents = 0;
  constructor(public maxDepth = 8) {}

  on<K extends keyof M>(type: K, fn: Handler<M[K]>, priority = 0): () => void {
    const list = this.handlers.get(type) ?? [];
    list.push({ fn, priority });
    list.sort((a, b) => b.priority - a.priority);
    this.handlers.set(type, list);
    return () => this.off(type, fn);
  }
  off<K extends keyof M>(type: K, fn: Handler<M[K]>): void {
    const list = this.handlers.get(type);
    if (!list) return;
    const i = list.findIndex((h) => h.fn === fn);
    if (i >= 0) list.splice(i, 1);
  }
  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const list = this.handlers.get(type);
    if (!list || list.length === 0) return;
    if (this.depth >= this.maxDepth) { this.droppedEvents++; return; }
    this.depth++;
    try { for (const h of list.slice()) h.fn(payload); } finally { this.depth--; }
  }
  clear(): void { this.handlers.clear(); }
}
