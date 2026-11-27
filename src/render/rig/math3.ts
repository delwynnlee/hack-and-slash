/**
 * Small 3D helpers for cut-out rigs (pure, allocation-free in hot paths).
 *
 * Rig-local space: x = forward (the entity's facing), y = the character's right side, z = up.
 * Units are world units (1 tile); the renderer projects them with the iso projection.
 */
export interface V3 { x: number; y: number; z: number }

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const setV3 = (o: V3, x: number, y: number, z: number): V3 => { o.x = x; o.y = y; o.z = z; return o; };
export const copyV3 = (o: V3, a: V3): V3 => { o.x = a.x; o.y = a.y; o.z = a.z; return o; };
export const lenV3 = (a: V3): number => Math.hypot(a.x, a.y, a.z);

/** Unit direction from azimuth (0 = forward, +π/2 = right) and elevation (+ = up; > π/2 tips backward). */
export function dirFromAngles(az: number, el: number, out: V3): V3 {
  const c = Math.cos(el);
  out.x = c * Math.cos(az);
  out.y = c * Math.sin(az);
  out.z = Math.sin(el);
  return out;
}

/**
 * Two-bone IK: place the middle joint (knee/elbow) for a chain root → mid → end with segment lengths
 * l1, l2 so that `end` is reached (or approached along the root→end line if out of reach). The joint
 * bends toward `pole` (a direction). Writes the middle joint to `mid` and the possibly clamped end
 * position to `endOut`.
 */
export function solveTwoBone(root: V3, end: V3, l1: number, l2: number, pole: V3, mid: V3, endOut: V3): void {
  let dx = end.x - root.x, dy = end.y - root.y, dz = end.z - root.z;
  let d = Math.hypot(dx, dy, dz);
  const maxD = (l1 + l2) * 0.999;
  const minD = Math.abs(l1 - l2) + 1e-4;
  if (d < 1e-6) { dx = 0; dy = 0; dz = -1; d = 1e-6; }
  const nx = dx / d, ny = dy / d, nz = dz / d;
  const dc = Math.min(maxD, Math.max(minD, d));
  endOut.x = root.x + nx * dc;
  endOut.y = root.y + ny * dc;
  endOut.z = root.z + nz * dc;
  const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // Component of the pole orthogonal to the chain axis.
  const pd = pole.x * nx + pole.y * ny + pole.z * nz;
  let px = pole.x - nx * pd, py = pole.y - ny * pd, pz = pole.z - nz * pd;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-6) {
    // Pole parallel to the chain: pick any perpendicular.
    px = -ny; py = nx; pz = 0;
    pl = Math.hypot(px, py, pz) || 1;
    if (pl < 1e-6) { px = 1; py = 0; pz = 0; pl = 1; }
  }
  mid.x = root.x + nx * a + (px / pl) * h;
  mid.y = root.y + ny * a + (py / pl) * h;
  mid.z = root.z + nz * a + (pz / pl) * h;
}

/** Rotate a local vector about the z axis (yaw) in place. */
export function yawV3(o: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang);
  const x = o.x * c - o.y * s;
  o.y = o.x * s + o.y * c;
  o.x = x;
  return o;
}

/** Rotate about the y axis (pitch: positive tips +z toward +x, i.e. leaning forward) in place. */
export function pitchV3(o: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang);
  const x = o.x * c + o.z * s;
  o.z = -o.x * s + o.z * c;
  o.x = x;
  return o;
}

/** Rotate about the x axis (roll: positive tips +z toward +y, i.e. leaning to the right) in place. */
export function rollV3(o: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang);
  const y = o.y * c + o.z * s;
  o.z = -o.y * s + o.z * c;
  o.y = y;
  return o;
}
