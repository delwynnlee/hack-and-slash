/**
 * FNV-1a (32-bit) checksum used to detect torn or tampered save slots.
 *
 * It hashes UTF-16 code units, which equals the standard byte-wise FNV-1a for ASCII text (all save
 * headers and almost all JSON). It is an integrity check, not a security measure.
 */
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function fnv1a32(text: string): number {
  let h = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

/** Eight lowercase hex digits. */
export function checksumHex(text: string): string {
  return fnv1a32(text).toString(16).padStart(8, '0');
}
