import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  Select,
  Stack,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getApiErrorMessage,
  useCloneEventSeriesMutation,
  useCreateEventSeriesMutation,
  useSplitEventSeriesMutation,
  useUpdateEventSeriesMutation,
} from '../../api/index.js';
import type {
  BookingConflict,
  Calendar,
  EventSeries,
  EventSeriesClone,
  EventSeriesPush,
  FieldErrors,
  Organization,
  RecurrenceFreq,
  RecurrenceInput,
} from '../../types/index.js';
import { validateEventSeriesForm } from '../../validation.js';
import { BookingConflictsAlert } from '../BookingConflictsAlert/index.js';
import DateField from '../DateField/index.js';
import DateTimeField from '../DateTimeField/index.js';

interface EventSeriesDialogProps {
  open: boolean;
  series: EventSeries | null;
  // When set, the dialog clones this series: the save creates a new,
  // independent series with the entered schedule, inheriting everything else.
  cloneOf?: EventSeries | null;
  // When set, the dialog edits the given occurrence "and all following": the
  // save splits the series so the occurrence starts a new, independent series.
  splitOccurrenceStart?: string | null;
  calendars: Calendar[];
  organizations: Organization[];
  onClose: () => void;
  onSaved: (saved: EventSeries) => void;
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

function toLocalInputValue(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function EventSeriesDialog({
  open,
  series,
  cloneOf = null,
  splitOccurrenceStart = null,
  calendars,
  organizations,
  onClose,
  onSaved,
}: EventSeriesDialogProps) {
  const { t } = useTranslation();
  // Backend error (not attributable to a single field); shown as a generic Alert.
  const [error, setError] = useState<string | null>(null);
  // Booking conflicts reported by the save; shown as a warning, the save succeeded.
  const [conflicts, setConflicts] = useState<BookingConflict[] | undefined>(undefined);
  // Field-level validation errors; shown below the offending input.
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [splitEventSeries, { isLoading: savingSplit }] = useSplitEventSeriesMutation();
  const [updateEventSeries, { isLoading: savingUpdate }] = useUpdateEventSeriesMutation();
  const [createEventSeries, { isLoading: savingCreate }] = useCreateEventSeriesMutation();
  const [cloneEventSeries, { isLoading: savingClone }] = useCloneEventSeriesMutation();
  const saving = savingSplit || savingUpdate || savingCreate || savingClone;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [calendarId, setCalendarId] = useState('');
  const [start, setStart] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [isAllDay, setIsAllDay] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [isPublic, setIsPublic] = useState(false);
  const [timezone, setTimezone] = useState('');

  const [repeats, setRepeats] = useState(false);
  const [freq, setFreq] = useState<RecurrenceFreq>('WEEKLY');
  const [interval, setInterval] = useState('1');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [monthDays, setMonthDays] = useState('');
  const [until, setUntil] = useState('');
  const [count, setCount] = useState('');

  // In clone mode the form is pre-filled from the source series; the entered
  // schedule replaces the source's.
  const source = cloneOf ?? series;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConflicts(undefined);
    setFieldErrors({});
    if (source) {
      setTitle(source.title);
      setDescription(source.description ?? '');
      setCalendarId(source.calendarId);
      // In split mode ("this and all following") the new series starts at the
      // selected occurrence, not at the original series' start.
      setStart(toLocalInputValue(splitOccurrenceStart ?? source.start));
      setDurationMinutes(String(source.durationMinutes));
      setIsAllDay(source.isAllDay);
      setIsVisible(source.isVisible);
      setIsPublic(source.isPublic);
      setTimezone(source.timezone);
      const recurrence = source.recurrence;
      setRepeats(recurrence !== null);
      setFreq(recurrence?.freq ?? 'WEEKLY');
      setInterval(String(recurrence?.interval ?? 1));
      setWeekdays(recurrence?.byWeekdays ?? []);
      setMonthDays(recurrence?.byMonthDays?.join(', ') ?? '');
      setUntil(recurrence?.until ? recurrence.until.slice(0, 10) : '');
      setCount(recurrence?.count ? String(recurrence.count) : '');
    } else {
      setTitle('');
      setDescription('');
      setCalendarId('');
      setStart(toLocalInputValue(new Date().toISOString()));
      setDurationMinutes('60');
      setIsAllDay(false);
      setIsVisible(true);
      setIsPublic(false);
      setTimezone('');
      setRepeats(false);
      setFreq('WEEKLY');
      setInterval('1');
      setWeekdays([]);
      setMonthDays('');
      setUntil('');
      setCount('');
    }
  }, [open, source, splitOccurrenceStart]);

  // In create mode, default to the first calendar once the calendars have
  // loaded. This must not reset the rest of the form (e.g. a typed title).
  useEffect(() => {
    if (open && !source && !calendarId && calendars.length > 0) {
      setCalendarId(calendars[0].id);
    }
  }, [open, source, calendarId, calendars]);

  const selectedCalendar = calendars.find(calendar => calendar.id === calendarId);
  const calendarOrganization = organizations.find(
    organization => organization.id === selectedCalendar?.organizationId,
  );

  const buildRecurrence = (): RecurrenceInput | null => {
    if (!repeats) return null;
    const parsedInterval = Number.parseInt(interval, 10);
    const parsedCount = Number.parseInt(count, 10);
    const parsedMonthDays = monthDays
      .split(',')
      .map(value => Number.parseInt(value.trim(), 10))
      .filter(value => !Number.isNaN(value));
    const recurrence: RecurrenceInput = { freq };
    if (parsedInterval > 1) recurrence.interval = parsedInterval;
    if (freq === 'WEEKLY' && weekdays.length > 0) recurrence.byWeekdays = [...weekdays].sort();
    if (freq === 'DAILY' && weekdays.length > 0) recurrence.byWeekdays = [...weekdays].sort();
    if (freq === 'MONTHLY' && parsedMonthDays.length > 0) recurrence.byMonthDays = parsedMonthDays;
    if (until) recurrence.until = new Date(until).toISOString();
    if (parsedCount > 0) recurrence.count = parsedCount;
    return recurrence;
  };

  // Clears the error of a field once the user edits it.
  const clearFieldError = (field: string) => {
    setFieldErrors(prev => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSave = async () => {
    setError(null);
    setConflicts(undefined);
    const validationErrors = validateEventSeriesForm(
      { title, calendarId, start, durationMinutes },
      t,
    );
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      return;
    }
    const duration = Number.parseInt(durationMinutes, 10);

    const payload: EventSeriesPush = {
      title: title.trim(),
      description: description.trim() || null,
      calendarId,
      start: new Date(start).toISOString(),
      durationMinutes: duration,
      isAllDay,
      isVisible,
      isPublic,
      recurrence: buildRecurrence(),
    };
    if (timezone.trim()) payload.timezone = timezone.trim();

    try {
      let result: EventSeries | undefined;
      if (cloneOf) {
        result = await cloneEventSeries({
          seriesId: cloneOf.id,
          data: payload as EventSeriesClone,
        }).unwrap();
      } else if (splitOccurrenceStart && series) {
        result = await splitEventSeries({
          seriesId: series.id,
          occurrenceStart: splitOccurrenceStart,
          data: payload,
        }).unwrap();
      } else if (series) {
        result = await updateEventSeries({ seriesId: series.id, data: payload }).unwrap();
      } else {
        result = await createEventSeries(payload).unwrap();
      }
      if (result.conflicts && result.conflicts.length > 0) {
        // The save succeeded, but the booking overlaps other events: keep the
        // dialog open and flag the conflicts so the organizer can adjust.
        // (onSaved/onClose are not called: callers navigate away on them, and
        // the mutation's invalidated tags refresh the lists on return.)
        setConflicts(result.conflicts);
      } else {
        onSaved(result);
        onClose();
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const weekdayNames: Record<number, string> = {
    1: t('events.weekdayMon'),
    2: t('events.weekdayTue'),
    3: t('events.weekdayWed'),
    4: t('events.weekdayThu'),
    5: t('events.weekdayFri'),
    6: t('events.weekdaySat'),
    7: t('events.weekdaySun'),
  };

  return (
    <Modal
      opened={open}
      onClose={onClose}
      title={
        cloneOf
          ? t('events.cloneSeries')
          : splitOccurrenceStart
            ? t('events.editFollowingTitle')
            : series
              ? t('events.editSeries')
              : t('events.newSeries')
      }
      size="md"
    >
      <Stack gap="sm" mt="sm">
        {cloneOf && (
          <Alert color="blue" variant="light">
            {t('events.cloneHint')}
          </Alert>
        )}
        {splitOccurrenceStart && (
          <Alert color="yellow" variant="light">
            {t('events.splitWarning')}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        <BookingConflictsAlert conflicts={conflicts} />
        <TextInput
          label={t('events.seriesTitle')}
          value={title}
          onChange={event => {
            setTitle(event.target.value);
            clearFieldError('title');
          }}
          error={fieldErrors.title}
          required
        />
        <Textarea
          label={t('common.description')}
          value={description}
          onChange={event => setDescription(event.target.value)}
          minRows={2}
        />
        <Select
          label={t('events.calendar')}
          data={calendars.map(c => ({ value: c.id, label: c.name }))}
          value={calendarId || null}
          onChange={value => {
            setCalendarId(value ?? '');
            clearFieldError('calendarId');
          }}
          error={fieldErrors.calendarId}
          required
        />
        <DateTimeField
          label={t('events.start')}
          value={start}
          onChange={value => {
            setStart(value);
            clearFieldError('start');
          }}
          error={fieldErrors.start}
          required
        />
        <TextInput
          label={t('events.durationMinutes')}
          type="number"
          value={durationMinutes}
          onChange={event => {
            setDurationMinutes(event.target.value);
            clearFieldError('durationMinutes');
          }}
          error={fieldErrors.durationMinutes}
        />
        <TextInput
          label={t('events.timezone')}
          value={timezone}
          onChange={event => setTimezone(event.target.value)}
          placeholder={calendarOrganization?.defaultTimezone || 'UTC'}
          description={t('events.timezoneHint')}
        />
        <Checkbox
          checked={isAllDay}
          onChange={event => setIsAllDay(event.target.checked)}
          label={t('events.allDay')}
        />
        <Checkbox
          checked={isVisible}
          onChange={event => setIsVisible(event.target.checked)}
          label={t('events.visible')}
        />
        <Checkbox
          checked={isPublic}
          onChange={event => setIsPublic(event.target.checked)}
          label={t('events.public')}
        />
        <Checkbox
          checked={repeats}
          onChange={event => setRepeats(event.target.checked)}
          label={t('events.repeats')}
        />
        {repeats && (
          <>
            <Select
              label={t('events.frequency')}
              data={[
                { value: 'DAILY', label: t('events.freqDaily') },
                { value: 'WEEKLY', label: t('events.freqWeekly') },
                { value: 'MONTHLY', label: t('events.freqMonthly') },
                { value: 'YEARLY', label: t('events.freqYearly') },
              ]}
              value={freq}
              onChange={value => setFreq((value ?? 'WEEKLY') as RecurrenceFreq)}
            />
            <TextInput
              label={t('events.interval')}
              type="number"
              value={interval}
              onChange={event => setInterval(event.target.value)}
            />
            {(freq === 'WEEKLY' || freq === 'DAILY') && (
              <Group gap="xs" mb={4}>
                {WEEKDAYS.map(day => (
                  <Button
                    key={day}
                    size="xs"
                    variant={weekdays.includes(day) ? 'filled' : 'default'}
                    onClick={() =>
                      setWeekdays(prev =>
                        prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day],
                      )
                    }
                  >
                    {weekdayNames[day]}
                  </Button>
                ))}
              </Group>
            )}
            {freq === 'MONTHLY' && (
              <TextInput
                label={t('events.monthDays')}
                value={monthDays}
                onChange={event => setMonthDays(event.target.value)}
                description={t('events.monthDaysHint')}
              />
            )}
            <DateField label={t('events.until')} value={until} onChange={setUntil} />
            <TextInput
              label={t('events.count')}
              type="number"
              value={count}
              onChange={event => setCount(event.target.value)}
            />
          </>
        )}
      </Stack>
      <Group justify="flex-end" mt="md">
        <Button variant="default" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant="filled" disabled={saving} onClick={handleSave}>
          {t('common.save')}
        </Button>
      </Group>
    </Modal>
  );
}

export default EventSeriesDialog;
