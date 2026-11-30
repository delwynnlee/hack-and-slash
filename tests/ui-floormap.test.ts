/**
 * Floor map (SPEC §7.2; R22; M2_PLAN §3.8 `ui-floormap`: only visited / seen rooms). The pure model
 * (`ui/expedition/floormap.ts`) on the authored floors (tests/fixtures/layouts via tests/fixtures/expeditionUi.ts):
 * visited ∪ door-edge neighbours are drawn and nothing else; the secret only once revealed; the stairs and the sealed
 * Vigil gate only once seen; markers, states, Rare+ dots, doors (never the secret link); plus the layout (✕ in the
 * thumb column at both sizes × both hands, the map box inside the usable area) and the grid fit.
 */
import { describe, expect, it } from 'vitest';
import { fitGrid, floorMapModel, seenRooms } from '../src/ui/expedition/floormap';
import { floorMapLayout } from '../src/ui/expedition/layout';
import { overlaps, type Rect } from '../src/ui/items/layout';
import { sampleFloorMapInput } from './fixtures/expeditionUi';

const ids = (m: ReturnType<typeof floorMapModel>): number[] => m.rooms.map((r) => r.id).sort((a, b) => a - b);
const room = (m: ReturnType<typeof floorMapModel>, id: number) => m.rooms.find((r) => r.id === id);

describe('floor map model: only visited and seen rooms (R22)', () => {
  it('floor 2 mid-floor: visited ∪ door neighbours are drawn; unseen rooms (and the stairs) are not', () => {
    const m = floorMapModel(sampleFloorMapInput());
    expect(ids(m)).toEqual([0, 1, 2, 3, 4, 8, 9, 10, 11, 12]);
    for (const hidden of [5, 6, 7]) expect(room(m, hidden), `room ${hidden}`).toBeUndefined();
    expect(m.rooms.some((r) => r.marker === 'stairs')).toBe(false);
  });

  it('states: the current room outlined, cleared filled, visited, seen through a door', () => {
    const m = floorMapModel(sampleFloorMapInput());
    expect(room(m, 3)?.state).toBe('current');
    for (const c of [0, 1, 2, 8, 9, 10]) expect(room(m, c)?.state).toBe('cleared');
    expect(room(m, 12)?.state).toBe('visited');
    expect(room(m, 4)?.state).toBe('seen');
    expect(room(m, 11)?.state).toBe('seen');
    expect(room(m, 3)?.label).toContain('you are here');
  });

  it('markers: the room beyond each seen door (elite skull, treasure chest), "?" for an unknown seen room, the reliquary', () => {
    const m = floorMapModel(sampleFloorMapInput());
    expect(room(m, 4)?.marker).toBe('elite');
    expect(room(m, 11)?.marker).toBe('treasure');
    expect(room(m, 12)?.marker).toBe('secret');
    expect(room(m, 2)?.marker).toBeNull();
    const early = floorMapModel(sampleFloorMapInput(2, { visited: [0] }));
    expect(ids(early)).toEqual([0, 1]);
    expect(room(early, 1)?.marker).toBe('unknown');
    expect(early.legend.map((l) => l.marker)).toEqual(['unknown']);
  });

  it('the secret only once revealed: its host visited is not enough', () => {
    const hidden = floorMapModel(sampleFloorMapInput(2, { visited: [0, 1, 8], secretRevealed: false }));
    expect(ids(hidden)).not.toContain(12);
    // Even a (stale) visited secret is not drawn while unrevealed.
    expect(seenRooms(sampleFloorMapInput().layout, [0, 1, 8, 12], false).has(12)).toBe(false);
    const shown = floorMapModel(sampleFloorMapInput(2, { visited: [0, 1, 8], secretRevealed: true }));
    expect(room(shown, 12)?.state).toBe('seen');
    expect(room(shown, 12)?.secret).toBe(true);
  });

  it('the stairs appear once seen; floor 3 shows the sealed Vigil gate (marker gate), not stairs', () => {
    const f2 = floorMapModel(sampleFloorMapInput(2, { visited: [0, 1, 2, 3, 4, 5, 6] }));
    expect(room(f2, 7)).toMatchObject({ marker: 'stairs', state: 'seen' });
    const f3 = sampleFloorMapInput(3, { visited: [0, 1, 2, 3, 4, 5, 6, 7] });
    const m3 = floorMapModel(f3);
    expect(room(m3, f3.layout.exit)).toMatchObject({ marker: 'gate', state: 'seen' });
    expect(m3.rooms.some((r) => r.marker === 'stairs')).toBe(false);
    expect(ids(floorMapModel(sampleFloorMapInput(3)))).toEqual([0, 1]);
  });

  it('Rare+ ground left: one dot per drawn room in the best rarity; Common / Magic and unseen rooms get none', () => {
    const base = sampleFloorMapInput();
    expect(room(floorMapModel(base), 10)?.dot).toBe('rare');
    const m = floorMapModel({
      ...base, groundRare: [{ roomId: 10, rarity: 'magic' }, { roomId: 9, rarity: 'rare' }, { roomId: 9, rarity: 'legendary' }, { roomId: 6, rarity: 'mythic' }],
    });
    expect(room(m, 10)?.dot).toBeNull();
    expect(room(m, 9)?.dot).toBe('legendary');
    expect(room(m, 6)).toBeUndefined();
    expect(m.legend.some((l) => l.marker === 'dot')).toBe(true);
  });

  it('doors: only between drawn rooms with a visited side, never the secret link; each sits on the shared boundary', () => {
    const input = sampleFloorMapInput();
    const m = floorMapModel(input);
    const drawn = new Set(m.rooms.map((r) => r.id));
    const visited = new Set(input.visited);
    expect(m.doors.length).toBeGreaterThan(0);
    for (const d of m.doors) {
      expect(d.kind).toBe('door');
      expect(drawn.has(d.a) && drawn.has(d.b)).toBe(true);
      expect(visited.has(d.a) || visited.has(d.b)).toBe(true);
      expect(d.x).toBeGreaterThanOrEqual(0);
      expect(d.y).toBeGreaterThanOrEqual(0);
      expect(d.x).toBeLessThanOrEqual(m.cellsW);
      expect(d.y).toBeLessThanOrEqual(m.cellsH);
      // On a vertical wall the door's x is a cell boundary; on a horizontal one its y.
      const onLine = d.vertical ? Math.abs(d.x - Math.round(d.x)) : Math.abs(d.y - Math.round(d.y));
      expect(onLine, `edge ${d.id}`).toBeLessThan(0.1);
    }
    expect(m.doors.some((d) => d.a === 3 && d.b === 4)).toBe(true);
    expect(m.doors.some((d) => (d.a === 4 && d.b === 5) || (d.a === 5 && d.b === 4))).toBe(false);
  });

  it('title and sub line: floor name, Descent, floor and chambers cleared (secret excluded)', () => {
    const m = floorMapModel(sampleFloorMapInput());
    expect(m.title).toBe('The Niche Galleries');
    expect(m.sub).toBe('Descent I · Floor 2 of 3 · 6 of 12 chambers cleared');
    expect([m.cellsW, m.cellsH]).toEqual([5, 4]);
  });
});

describe('floor map layout and grid fit', () => {
  const SIZES = [
    { width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 } },
    { width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
  ];
  const inside = (r: Rect, box: Rect): boolean => r.x >= box.x && r.x + r.w <= box.x + box.w && r.y >= box.y && r.y + r.h <= box.y + box.h;
  for (const s of SIZES) {
    for (const leftHanded of [false, true]) {
      it(`${s.width} x ${s.height}, ${leftHanded ? 'left' : 'right'}-handed: ✕ in the thumb column; the map inside the usable area`, () => {
        const l = floorMapLayout({ ...s, leftHanded });
        expect(l.close.w).toBeGreaterThanOrEqual(44);
        expect(l.close.h).toBeGreaterThanOrEqual(44);
        expect(inside(l.close, l.thumb)).toBe(true);
        expect(overlaps(l.close, l.map)).toBe(false);
        expect(overlaps(l.close, l.title)).toBe(false);
        expect(l.map.y + l.map.h).toBeLessThanOrEqual(s.height - s.safe.bottom);
        expect(l.map.x).toBeGreaterThanOrEqual(s.safe.left);
        expect(l.map.x + l.map.w).toBeLessThanOrEqual(s.width - s.safe.right);
        expect(l.map.h).toBeGreaterThan(250);
        const f = fitGrid(5, 4, l.map.w, l.map.h - 18);
        expect(f.cell * 5).toBeLessThanOrEqual(l.map.w);
        expect(f.cell * 4).toBeLessThanOrEqual(l.map.h - 18);
        expect(f.cell).toBeGreaterThanOrEqual(56);
      });
    }
  }
});
