/**
 * Real multi-touch through the Chrome DevTools Protocol (Input.dispatchTouchEvent).
 *
 * Chromium semantics used here: touchStart / touchMove carry every finger currently down;
 * touchEnd carries exactly the fingers being lifted. Fingers are tracked by id so callers can
 * press, drag and lift independently (joystick + held attack + ability drag at the same time).
 *
 * Events are pipelined: each call snapshots the finger set and queues the CDP command behind the
 * previous one without waiting for the page to acknowledge it. With software WebGL a page may take
 * a whole (slow) frame to acknowledge each touch event; waiting would make the driver react
 * several frames late. Order is preserved; `flush()` waits for everything queued.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class TouchScreen {
  constructor(cdp) {
    this.cdp = cdp;
    this.active = new Map();
    this.queue = Promise.resolve();
    this.pending = 0;
    this.errors = [];
  }

  static async attach(page) {
    return new TouchScreen(await page.context().newCDPSession(page));
  }

  isDown(id) { return this.active.has(id); }

  send(type, points, timestamp) {
    const touchPoints = points.map((p) => ({ id: p.id, x: p.x, y: p.y, radiusX: 11, radiusY: 11, force: 1 }));
    this.pending++;
    const params = timestamp === undefined ? { type, touchPoints } : { type, touchPoints, timestamp };
    this.queue = this.queue
      .then(() => this.cdp.send('Input.dispatchTouchEvent', params))
      .catch((err) => { this.errors.push(String(err)); })
      .finally(() => { this.pending--; });
    return this.queue;
  }

  /** Wait until every queued touch event has been delivered. */
  flush() { return this.queue; }

  down(id, x, y) {
    this.active.set(id, { id, x, y });
    return this.send('touchStart', [...this.active.values()]);
  }

  move(id, x, y) {
    const p = this.active.get(id);
    if (!p) return this.down(id, x, y);
    p.x = x;
    p.y = y;
    return this.send('touchMove', [...this.active.values()]);
  }

  up(id) {
    const p = this.active.get(id);
    if (!p) return this.queue;
    this.active.delete(id);
    return this.send('touchEnd', [{ ...p }]);
  }

  async releaseAll() {
    for (const id of [...this.active.keys()]) this.up(id);
    await this.flush();
  }

  /** Tap: finger down then up (queued back to back; the page sees a press of at least one frame). */
  tap(id, x, y) {
    this.down(id, x, y);
    return this.up(id);
  }

  /**
   * A quick tap whose down and up carry explicit event timestamps `holdMs` apart (CDP `timestamp`), so a
   * gesture rule on the tap's duration (a 400 ms select tap, a 200 ms tap-through) sees a finger's real
   * duration rather than the software-rendered page's acknowledgement delay between the two commands.
   */
  quickTap(id, x, y, holdMs = 80) {
    const t0 = Date.now() / 1000;
    this.active.set(id, { id, x, y });
    this.send('touchStart', [...this.active.values()], t0);
    this.active.delete(id);
    return this.send('touchEnd', [{ id, x, y }], t0 + holdMs / 1000);
  }

  /**
   * Press at (x, y), drag by (dx, dy) in `steps` and lift. `whileHeld` runs once the drag has been
   * delivered and before the lift (e.g. to screenshot the aim preview).
   */
  async drag(id, x, y, dx, dy, { steps = 4, whileHeld } = {}) {
    this.down(id, x, y);
    for (let i = 1; i <= steps; i++) this.move(id, x + (dx * i) / steps, y + (dy * i) / steps);
    if (whileHeld) {
      await this.flush();
      await sleep(30);
      await whileHeld();
    }
    return this.up(id);
  }
}
