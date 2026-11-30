/**
 * Wire formats of the save system (pure string functions, no storage access).
 *
 * Slot record (one per A/B slot key):
 *     HC|<seq>|<version>|<checksum>|<json>
 *   checksum = FNV-1a hex of "<seq>|<version>|<json>". The header fields never contain '|', so the JSON
 *   (which may) is everything after the fourth separator.
 *
 * Export string (portable backup, e.g. pasted into a note):
 *     HCX1.<base64 of UTF-8 "<checksum>|<key>|<version>|<json>">
 *   checksum = FNV-1a hex of "<key>|<version>|<json>".
 */
import { checksumHex } from './checksum';

const SLOT_PREFIX = 'HC|';
const EXPORT_PREFIX = 'HCX1.';

export interface DecodedSlot {
  seq: number;
  version: number;
  data: unknown;
}

export function encodeSlot(seq: number, version: number, json: string): string {
  const body = `${seq}|${version}|${json}`;
  return `${SLOT_PREFIX}${seq}|${version}|${checksumHex(body)}|${json}`;
}

function isWholeNumber(text: string): boolean {
  return /^\d{1,15}$/.test(text);
}

/**
 * The sequence number in a slot record's header, NOT verified (no checksum, no JSON parse): a cheap upper bound for
 * `SaveStore.hasExternalWrite`, which confirms a high one with the full decode. 0 when the record has no valid header.
 */
export function slotHeaderSeq(raw: string | null): number {
  if (!raw || !raw.startsWith(SLOT_PREFIX)) return 0;
  const s1 = raw.indexOf('|', SLOT_PREFIX.length);
  const seqText = s1 < 0 ? '' : raw.slice(SLOT_PREFIX.length, s1);
  return isWholeNumber(seqText) ? Number(seqText) : 0;
}

/** Null when the record is missing, malformed, fails its checksum or holds invalid JSON. */
export function decodeSlot(raw: string | null): DecodedSlot | null {
  if (!raw || !raw.startsWith(SLOT_PREFIX)) return null;
  const s1 = raw.indexOf('|', SLOT_PREFIX.length);
  const s2 = s1 < 0 ? -1 : raw.indexOf('|', s1 + 1);
  const s3 = s2 < 0 ? -1 : raw.indexOf('|', s2 + 1);
  if (s3 < 0) return null;
  const seqText = raw.slice(SLOT_PREFIX.length, s1);
  const versionText = raw.slice(s1 + 1, s2);
  const sum = raw.slice(s2 + 1, s3);
  const json = raw.slice(s3 + 1);
  if (!isWholeNumber(seqText) || !isWholeNumber(versionText)) return null;
  if (checksumHex(`${seqText}|${versionText}|${json}`) !== sum) return null;
  try {
    return { seq: Number(seqText), version: Number(versionText), data: JSON.parse(json) };
  } catch {
    return null;
  }
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function encodeExport(key: string, version: number, json: string): string {
  const body = `${key}|${version}|${json}`;
  return EXPORT_PREFIX + utf8ToBase64(`${checksumHex(body)}|${body}`);
}

export type ExportDecodeError = 'format' | 'checksum';
export type DecodedExport = { ok: true; key: string; version: number; data: unknown } | { ok: false; error: ExportDecodeError };

export function decodeExport(text: string): DecodedExport {
  const compact = text.replace(/\s+/g, '');
  if (!compact.startsWith(EXPORT_PREFIX)) return { ok: false, error: 'format' };
  let decoded: string;
  try {
    decoded = base64ToUtf8(compact.slice(EXPORT_PREFIX.length));
  } catch {
    return { ok: false, error: 'format' };
  }
  const s0 = decoded.indexOf('|');
  const s1 = s0 < 0 ? -1 : decoded.indexOf('|', s0 + 1);
  const s2 = s1 < 0 ? -1 : decoded.indexOf('|', s1 + 1);
  if (s2 < 0) return { ok: false, error: 'format' };
  const sum = decoded.slice(0, s0);
  const body = decoded.slice(s0 + 1);
  if (checksumHex(body) !== sum) return { ok: false, error: 'checksum' };
  const key = decoded.slice(s0 + 1, s1);
  const versionText = decoded.slice(s1 + 1, s2);
  if (!isWholeNumber(versionText)) return { ok: false, error: 'format' };
  try {
    return { ok: true, key, version: Number(versionText), data: JSON.parse(decoded.slice(s2 + 1)) };
  } catch {
    return { ok: false, error: 'format' };
  }
}
