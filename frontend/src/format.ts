import { format } from 'date-fns';
import type { DateFormat, TimeFormat } from './types/index.js';

/** date-fns pattern per date format, used by formatDate/formatDateTime. */
export const DATE_FORMAT_PATTERNS: Record<DateFormat, string> = {
  ymd: 'yyyy-MM-dd',
  mdy: 'MM/dd/yyyy',
  dmy: 'dd/MM/yyyy',
};

/** date-fns pattern per time format. */
export const TIME_FORMAT_PATTERNS: Record<TimeFormat, string> = {
  '24h': 'HH:mm',
  '12h': 'hh:mm a',
};

/** Human-readable hint per date format, shown as the empty field's placeholder. */
export const DATE_FORMAT_HINTS: Record<DateFormat, string> = {
  ymd: 'YYYY-MM-DD',
  mdy: 'MM/DD/YYYY',
  dmy: 'DD/MM/YYYY',
};

/** Human-readable hint per time format, shown as the empty field's placeholder. */
export const TIME_FORMAT_HINTS: Record<TimeFormat, string> = {
  '24h': 'HH:mm',
  '12h': 'hh:mm AM/PM',
};

/** dayjs (Mantine pickers) pattern per date format, used as the pickers' valueFormat. */
export const DATE_PICKER_PATTERNS: Record<DateFormat, string> = {
  ymd: 'YYYY-MM-DD',
  mdy: 'MM/DD/YYYY',
  dmy: 'DD/MM/YYYY',
};

/** dayjs (Mantine pickers) pattern per time format. */
export const TIME_PICKER_PATTERNS: Record<TimeFormat, string> = {
  '24h': 'HH:mm',
  '12h': 'hh:mm A',
};

/** Formats a date or ISO datetime as a date in the given format, in local time. */
export function formatDate(value: string | Date, dateFormat: DateFormat): string {
  return format(value, DATE_FORMAT_PATTERNS[dateFormat]);
}

/** Formats a date or ISO datetime as date and time in the given formats, in local time. */
export function formatDateTime(
  value: string | Date,
  dateFormat: DateFormat,
  timeFormat: TimeFormat,
): string {
  return format(value, `${DATE_FORMAT_PATTERNS[dateFormat]} ${TIME_FORMAT_PATTERNS[timeFormat]}`);
}

/**
 * Browser detection rules for describeUserAgent, most specific first: Edge,
 * Opera and Chrome user agents also contain the Chrome and Safari tokens.
 */
const USER_AGENT_BROWSERS: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

/**
 * Operating system detection rules for describeUserAgent. Mobile systems
 * come first: an iPhone user agent also contains "like Mac OS X".
 */
const USER_AGENT_SYSTEMS: [RegExp, string][] = [
  [/Windows NT/, 'Windows'],
  [/Android/, 'Android'],
  [/iPhone|iPad/, 'iOS'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
];

/**
 * Describes a browser user agent as a short "Browser on OS" label for the
 * device list on the account page. Returns null when the string is empty or
 * nothing recognizable is found, so the caller can show a fallback label.
 */
export function describeUserAgent(userAgent: string): string | null {
  if (!userAgent) return null;
  const browser = USER_AGENT_BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = USER_AGENT_SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? null;
}
