import type { TFunction } from 'i18next';
import type { RecurrenceFreq, RecurrenceInput } from './types/index.js';

/** i18n keys of the weekday names, indexed by the rrule weekday number (1 = Monday). */
const WEEKDAY_KEYS = [
  '',
  'events.weekdayMon',
  'events.weekdayTue',
  'events.weekdayWed',
  'events.weekdayThu',
  'events.weekdayFri',
  'events.weekdaySat',
  'events.weekdaySun',
] as const;

const FREQ_LABEL_KEYS: Record<RecurrenceFreq, string> = {
  DAILY: 'events.freqDaily',
  WEEKLY: 'events.freqWeekly',
  MONTHLY: 'events.freqMonthly',
  YEARLY: 'events.freqYearly',
};

/**
 * Human-readable description of the recurrence pattern itself (frequency,
 * interval, weekdays/month days), without the end condition.
 */
export function describeRecurrencePattern(
  recurrence: RecurrenceInput | null,
  t: TFunction,
): string {
  if (!recurrence) return t('events.noRecurrence');
  const interval = recurrence.interval && recurrence.interval > 1 ? recurrence.interval : 1;
  let text =
    interval > 1
      ? t('events.recurrenceEveryN', { interval, freq: t(FREQ_LABEL_KEYS[recurrence.freq]) })
      : t(FREQ_LABEL_KEYS[recurrence.freq]);
  if (recurrence.freq === 'WEEKLY' && recurrence.byWeekdays?.length) {
    text += ` ${t('events.recurrenceOnDays', {
      days: recurrence.byWeekdays.map(day => t(WEEKDAY_KEYS[day])).join(', '),
    })}`;
  }
  if (recurrence.freq === 'MONTHLY' && recurrence.byMonthDays?.length) {
    text += ` ${t('events.recurrenceOnMonthDays', { days: recurrence.byMonthDays.join(', ') })}`;
  }
  return text;
}

/**
 * Human-readable description of the recurrence end condition (until date or
 * occurrence count); an empty string when the series never ends.
 */
export function describeRecurrenceEnd(
  recurrence: RecurrenceInput | null,
  t: TFunction,
  formatDate: (value: string | Date) => string,
): string {
  if (!recurrence) return '';
  const parts: string[] = [];
  if (recurrence.until) {
    parts.push(t('events.recurrenceUntil', { date: formatDate(recurrence.until) }));
  }
  if (recurrence.count) {
    parts.push(t('events.recurrenceCount', { count: recurrence.count }));
  }
  return parts.join(' ');
}

/** Full recurrence description: pattern plus end condition. */
export function describeRecurrence(
  recurrence: RecurrenceInput | null,
  t: TFunction,
  formatDate: (value: string | Date) => string,
): string {
  return [
    describeRecurrencePattern(recurrence, t),
    describeRecurrenceEnd(recurrence, t, formatDate),
  ]
    .filter(part => part !== '')
    .join(' ');
}
