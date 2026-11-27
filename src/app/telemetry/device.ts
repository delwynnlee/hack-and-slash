/**
 * Device snapshot for playtest reports: what the browser says about the phone it runs on.
 *
 * Read once per run (readDeviceInfo touches the DOM; describeOs / describeDevice are pure and
 * unit-tested). Honest limits, stated in the report: Safari freezes the iOS version in its user
 * agent (iOS 26 reports "18_6"), never exposes the model, Low Power Mode, battery or temperature, so
 * the tester fills those in by hand.
 */
import { isStandalone, readNavigatorInfo } from '../../ui/platform';

export interface DeviceInfo {
  userAgent: string;
  platform: string;
  /** window.devicePixelRatio. */
  dpr: number;
  /** screen.width × screen.height (points). */
  screen: string;
  /** innerWidth × innerHeight (points). */
  viewport: string;
  /** Launched from the Home Screen (standalone / fullscreen display mode). */
  standalone: boolean;
  /** screen.orientation.type, or 'landscape' / 'portrait' from the viewport. */
  orientation: string;
  /** navigator.hardwareConcurrency (0 = unknown). */
  cores: number;
  touchPoints: number;
  /** navigator.onLine at the start (false = offline launch / play). Absent in old reports. */
  online?: boolean;
  /** A service worker controls the page (it was served from the precache; offline launch works). */
  swControlled?: boolean;
}

/** "offline, served by the service worker" … for the report's Device line (pure). */
export function describeLaunch(d: Pick<DeviceInfo, 'online' | 'swControlled'>): string {
  if (d.online === undefined && d.swControlled === undefined) return 'launch n/a';
  const net = d.online === false ? 'offline' : 'online';
  const sw = d.swControlled ? 'service worker controlling' : 'no service worker';
  return d.online === false && d.swControlled ? `launch: OFFLINE from the service-worker cache` : `launch: ${net}, ${sw}`;
}

/** "iOS 18.6 (UA)", "Android 15", "macOS", "Windows" … from a user agent (pure). */
export function describeOs(ua: string, platform = '', touchPoints = 0): string {
  const ios = /\b(?:iPhone|iPad|iPod)\b.*?OS (\d+)[_.](\d+)(?:[_.](\d+))?/.exec(ua);
  if (ios) return `iOS ${ios[1]}.${ios[2]}${ios[3] ? `.${ios[3]}` : ''} (UA)`;
  if (/Macintosh|MacIntel/.test(ua) || platform === 'MacIntel') return touchPoints > 1 ? 'iPadOS (desktop UA)' : 'macOS';
  const android = /Android (\d+(?:\.\d+)?)/.exec(ua);
  if (android) return `Android ${android[1]}`;
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'unknown OS';
}

/** Browser engine family from a user agent (pure). */
export function describeBrowser(ua: string): string {
  if (/HeadlessChrome/.test(ua)) return 'Headless Chrome';
  if (/CriOS/.test(ua)) return 'Chrome (iOS)';
  if (/FxiOS/.test(ua)) return 'Firefox (iOS)';
  if (/EdgiOS|Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua) || /AppleWebKit/.test(ua)) return 'Safari';
  return 'unknown browser';
}

/** "iPhone" / "iPad" / "Android phone" / "desktop" class of device (the model is never exposed). */
export function describeDevice(ua: string, platform = '', touchPoints = 0): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (platform === 'MacIntel' && touchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  return touchPoints > 0 ? 'touch computer' : 'computer';
}

/** Live snapshot (DOM). */
export function readDeviceInfo(win: Window): DeviceInfo {
  const { nav, displayModeStandalone } = readNavigatorInfo(win);
  const scr = win.screen;
  const o = (scr as Screen & { orientation?: { type?: string } }).orientation;
  const w = win.innerWidth, h = win.innerHeight;
  return {
    userAgent: nav.userAgent,
    platform: nav.platform ?? '',
    dpr: Math.round((win.devicePixelRatio || 1) * 100) / 100,
    screen: scr ? `${scr.width}×${scr.height}` : 'n/a',
    viewport: `${w}×${h}`,
    standalone: isStandalone(nav, displayModeStandalone),
    orientation: o?.type ?? (w >= h ? 'landscape' : 'portrait'),
    cores: win.navigator.hardwareConcurrency ?? 0,
    touchPoints: nav.maxTouchPoints ?? 0,
    online: win.navigator.onLine !== false,
    swControlled: !!win.navigator.serviceWorker?.controller,
  };
}
