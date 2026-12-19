import type { Language } from '../i18n/index.js';

/** First day of the week shown in calendars. */
export type WeekStart = 'sunday' | 'monday';

/** Date format used when displaying dates: year-month-day, month-day-year or day-month-year. */
export type DateFormat = 'ymd' | 'mdy' | 'dmy';

/** Time format used when displaying times: 24-hour or 12-hour clock. */
export type TimeFormat = '24h' | '12h';

/** Instance-level settings served by GET /api/v1/instance-config. */
export interface InstanceConfig {
  /** True when the instance serves multiple organizations (MULTI_ORG=true). */
  multiOrg: boolean;
  /** True when S3 object storage is configured; attachment UI is hidden otherwise. */
  attachmentsEnabled: boolean;
  /** True in demo mode; attachment UI is visible but uploads are blocked. */
  demoMode: boolean;
  /** True when new users are auto-approved into the single organization (AUTO_APPROVE_USERS=true). */
  autoApproveUsers: boolean;
}

/** A user with no organization membership, waiting for admin approval. */
export interface PendingUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

/** What an attachment is attached to. Event occurrence ids are numeric strings. */
export type AttachmentEntityType =
  | 'organization'
  | 'team'
  | 'event_series'
  | 'event_occurrence'
  | 'user'
  | 'work_role';

/** Attachment as served by the API. */
export interface Attachment {
  id: string;
  organizationId: string | null;
  entityType: AttachmentEntityType;
  entityId: string;
  kind: 'file' | 'avatar';
  filename: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  description: string;
  /** Optional contact number in E.164 format (includes the country code). */
  phoneNumber: string | null;
  /** UI language (BCP 47 tag of a supported locale, e.g. 'en-GB'). */
  language: Language;
  /** First day of the week shown in calendars. */
  weekStart: WeekStart;
  /** Date format used when displaying dates. */
  dateFormat: DateFormat;
  /** Time format used when displaying times. */
  timeFormat: TimeFormat;
  permissions: string[];
  state: 'active' | 'inactive';
  isEmployed: boolean;
  isSuspended: boolean;
  isBlocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserPush {
  name?: string;
  email?: string;
  description?: string | null;
  state?: 'active' | 'inactive';
}

/** Fields a user may change on their own account (no `state`). */
export interface UserSelfUpdate {
  name?: string;
  email?: string;
  description?: string | null;
  /** E.164 format (includes the country code); null clears the number. */
  phoneNumber?: string | null;
  language?: Language;
  weekStart?: WeekStart;
  dateFormat?: DateFormat;
  timeFormat?: TimeFormat;
}

/** A login method (OAuth provider account) connected to the user's account. */
export interface AuthAccount {
  provider: string;
  providerAccountId: string;
  createdAt: string;
}

/** A login session (device) of the current user, as listed on the account page. */
export interface UserSession {
  id: number;
  userAgent: string;
  createdAt: string;
  lastUsedAt: string;
  /** True for the session this request was authenticated with. */
  isCurrent: boolean;
}

export interface UserListItem {
  id: string;
  name: string;
  /** True when the user has an absence overlapping the requested range. */
  hasAbsence: boolean;
  /** Work role assignments overlapping the requested range (0 when no range given). */
  assignmentCount: number;
}

/** A required certification the candidate does not hold, or holds only expired. */
export interface MissingCertification {
  certificationId: number;
  name: string;
  /**
   * Expiry date (YYYY-MM-DD) when the user holds the certification but it has
   * expired; null when the user does not hold it at all.
   */
  expiredDate: string | null;
}

/** A user listed as an assignment candidate for a work role slot. */
export interface AssignmentCandidate {
  id: string;
  name: string;
  /** True when the user has an absence overlapping the requested range. */
  hasAbsence: boolean;
  /** True when the user declared the slot's work role. */
  hasWorkRole: boolean;
  /** The qualification flag of the user's declared work role (false when not declared). */
  isQualified: boolean;
  /** Required certifications of the slot's work role the user is missing or holds expired. */
  missingCertifications: MissingCertification[];
  /** Assignments of the user overlapping the requested range (0 when no range given). */
  assignmentCount: number;
  /** Workload hours of the user overlapping the requested range (0 when no range given). */
  workloadHours: number;
}

export interface AuthProviderInfo {
  id: string;
  name: string;
  configured: boolean;
}

/** Maps field names to their validation error messages. */
export type FieldErrors = Record<string, string>;

export interface Organization {
  id: string;
  name: string;
  description: string;
  defaultTimezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationUpdate {
  name?: string;
  description?: string;
  defaultTimezone?: string;
}

export interface Calendar {
  id: string;
  name: string;
  googleCalendarId: string | null;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarPush {
  name: string;
  organizationId: string;
  googleCalendarId?: string | null;
}

/** ISO 8601 weekday: 1 = Monday .. 7 = Sunday. */
export type RecurrenceFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RecurrenceInput {
  freq: RecurrenceFreq;
  interval?: number;
  byWeekdays?: number[];
  byMonthDays?: number[];
  until?: string;
  count?: number;
}

/**
 * A booking conflict reported by a write: an occurrence of another series in
 * the same organization that overlaps the saved booking and shares the same
 * room, or whose site is reserved (whole-site reservation on either side).
 */
export interface BookingConflict {
  seriesId: number;
  title: string;
  /** Original occurrence start of the conflicting occurrence. */
  occurrenceStart: string;
  /** Effective start of the conflicting occurrence (after reschedule overrides). */
  start: string;
  /** Effective end of the conflicting occurrence. */
  end: string;
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
}

export interface EventSeries {
  id: number;
  title: string;
  description: string | null;
  calendarId: string;
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
  start: string;
  durationMinutes: number;
  isAllDay: boolean;
  timezone: string;
  isVisible: boolean;
  /** Public series are exposed through the organization's public calendar feed. */
  isPublic: boolean;
  rrule: string | null;
  recurrence: RecurrenceInput | null;
  /** The series this one was split from ("this and all following"), if any. */
  splitFromSeriesId: number | null;
  createdAt: string;
  updatedAt: string;
  /** Booking conflicts detected by the write that returned this series. */
  conflicts?: BookingConflict[];
}

export interface EventSeriesPush {
  title: string;
  description?: string | null;
  calendarId: string;
  start: string;
  durationMinutes?: number;
  isAllDay?: boolean;
  timezone?: string;
  isVisible?: boolean;
  isPublic?: boolean;
  recurrence?: RecurrenceInput | null;
  siteId?: string | null;
  roomId?: string | null;
  reserveWholeSite?: boolean;
}

export type EventSeriesUpdate = Partial<EventSeriesPush>;

/** Clone request: like a push, but `recurrence` is required (null = one-off). */
export type EventSeriesClone = Omit<EventSeriesPush, 'recurrence'> & {
  recurrence: RecurrenceInput | null;
};

export interface EventOccurrence {
  /** Stable ID of the materialized occurrence instance, or null if not yet materialized. */
  occurrenceId: number | null;
  seriesId: number;
  title: string;
  description: string | null;
  isAllDay: boolean;
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
  organizationId: string;
  organizationName: string;
  occurrenceStart: string;
  start: string;
  end: string;
  isRescheduled: boolean;
  isCancelled: boolean;
  exceptionId: number | null;
  /** True when the current user is assigned to a work role slot of this occurrence or its series. */
  isParticipant: boolean;
  /** True when the current user manages this series via a connected team (team leader or manager member). */
  isManager: boolean;
  /** Work role slot status indicators for this occurrence. */
  workRoleSlots: OccurrenceSlotStatus[];
  /** Titles of critical, unfilled slots whose work role the current user manages for this series. */
  managedUnfilledCriticalSlots: string[];
  /** Number of info slots visible for this occurrence (occurrence-level when materialized, else parent). */
  infoSlotCount?: number;
  /** How many of those info slots have a non-empty value. */
  filledInfoSlotCount?: number;
}

/** Status indicator for a single work role slot of an occurrence. */
export interface OccurrenceSlotStatus {
  slotId: number;
  title: string;
  workRoleId: number | null;
  workRoleName: string | null;
  isCritical: boolean;
  /** Number of users assigned to this slot. */
  assigneeCount: number;
}

/**
 * Builds the URL reference for an occurrence: the stable numeric ID when
 * materialized, or a temporary `tmp:{seriesId}:{isoStart}` key otherwise.
 */
export function occurrenceRef(
  occurrence: Pick<EventOccurrence, 'occurrenceId' | 'seriesId' | 'occurrenceStart'>,
): string {
  return occurrence.occurrenceId !== null
    ? String(occurrence.occurrenceId)
    : `tmp:${occurrence.seriesId}:${occurrence.occurrenceStart}`;
}

export interface EventException {
  id: number;
  seriesId: number;
  occurrenceStart: string;
  isCancelled: boolean;
  overrideStart: string | null;
  overrideEnd: string | null;
  createdAt: string;
  updatedAt: string;
  /** Booking conflicts of the rescheduled occurrence. */
  conflicts?: BookingConflict[];
}

export interface EventWorkRoleAssignment {
  id: number;
  eventWorkRoleId: number;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface EventWorkRole {
  id: number;
  seriesId: number;
  /** NULL = parent (series-level) slot; non-NULL = occurrence-level inherited slot. */
  occurrenceId: number | null;
  inheritedFromWorkRoleId: number | null;
  title: string;
  description: string;
  isCritical: boolean;
  workRoleId: number | null;
  workRoleName: string | null;
  assignments: EventWorkRoleAssignment[];
  createdAt: string;
  updatedAt: string;
}

export interface EventWorkRolePush {
  title: string;
  description?: string;
  occurrenceStart?: string | null;
  occurrenceId?: number | null;
  isCritical?: boolean;
  workRoleId?: number | null;
}

export type EventWorkRoleUpdate = Partial<EventWorkRolePush>;

// --- Event info slots ---

/** A form-like text field of an event: parent template on the series, per-occurrence copies hold the value. */
export interface EventInfoSlot {
  id: number;
  seriesId: number;
  /** NULL = parent (series-level) info slot; non-NULL = occurrence-level inherited slot. */
  occurrenceId: number | null;
  inheritedFromInfoSlotId: number | null;
  title: string;
  description: string;
  /** The filled text; NULL = not filled yet. */
  value: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventInfoSlotPush {
  title: string;
  description?: string;
  value?: string | null;
}

export type EventInfoSlotUpdate = Partial<EventInfoSlotPush>;

// --- Staffing workload ---

export interface StaffingWorkloadWeek {
  /** ISO start (Monday) of the week bucket. */
  start: string;
  count: number;
  hours: number;
}

export interface StaffingWorkloadItem {
  userId: string;
  name: string;
  assignmentCount: number;
  hours: number;
  criticalAssignmentCount: number;
  hasAbsence: boolean;
  weeks: StaffingWorkloadWeek[];
}

export interface StaffingWorkloadResponse {
  items: StaffingWorkloadItem[];
}

// --- Event readiness ---

export interface RoleReadiness {
  workRoleId: number | null;
  workRoleName: string;
  required: number;
  filled: number;
  isCritical: boolean;
  isUnfilled: boolean;
}

export interface EventReadiness {
  roles: RoleReadiness[];
  isReady: boolean;
  unfilledCriticalCount: number;
}

/** A work role slot of an occurrence that a user is assigned to. */
export interface UserEventAssignmentRole {
  slotId: number;
  title: string;
  workRoleId: number | null;
  workRoleName: string | null;
  isCritical: boolean;
}

/** An occurrence together with the slots the user is assigned to. */
export interface UserEventAssignment {
  occurrenceId: number | null;
  seriesId: number;
  title: string;
  organizationId: string;
  organizationName: string;
  occurrenceStart: string;
  start: string;
  end: string;
  isRescheduled: boolean;
  isCancelled: boolean;
  roles: UserEventAssignmentRole[];
}

export interface EventComment {
  id: number;
  seriesId: number;
  userId: string;
  userName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventOccurrenceDetail {
  series: EventSeries;
  occurrence: EventOccurrence;
  /** Slots visible for this occurrence: occurrence-level + parent-level. */
  workRoles: EventWorkRole[];
  /** Parent (series-level) slots only. */
  parentWorkRoles: EventWorkRole[];
  /** Occurrence-level (inherited) slots only. */
  occurrenceWorkRoles: EventWorkRole[];
  /** Parent slots not yet imported into this occurrence. */
  missingParentWorkRoles: EventWorkRole[];
  /** Info slots visible for this occurrence (occurrence-level when materialized, otherwise parent). */
  infoSlots: EventInfoSlot[];
  /** Parent (series-level) info slots only. */
  parentInfoSlots: EventInfoSlot[];
  /** Occurrence-level (inherited) info slots only. */
  occurrenceInfoSlots: EventInfoSlot[];
  /** Parent info slots not yet imported into this occurrence. */
  missingParentInfoSlots: EventInfoSlot[];
  comments: EventComment[];
  readiness: EventReadiness;
}

// --- Teams ---

export interface TeamWorkRoleLink {
  id: number;
  name: string;
}

export interface TeamEventSeriesLink {
  id: number;
  title: string;
}

export interface Team {
  id: string;
  name: string;
  description: string;
  organizationId: string;
  teamLeaderId: string | null;
  teamLeaderName: string | null;
  /** Work roles assigned to the team. */
  workRoles: TeamWorkRoleLink[];
  /** Event series assigned to the team. */
  eventSeries: TeamEventSeriesLink[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamPush {
  name: string;
  description?: string;
  organizationId: string;
  teamLeaderId?: string | null;
  workRoleIds?: number[];
  eventSeriesIds?: number[];
}

export interface TeamUpdate {
  name?: string;
  description?: string;
  teamLeaderId?: string | null;
  workRoleIds?: number[];
  eventSeriesIds?: number[];
}

export interface TeamMember {
  id: number;
  teamId: string;
  userId: string;
  userName: string;
  userEmail: string;
  /** When true, the member can manage this specific team. */
  isManager: boolean;
  /** True when the member currently has an active absence. */
  hasActiveAbsence: boolean;
  createdAt: string;
}

export interface TeamMemberUpdate {
  isManager?: boolean;
}

// --- Sites ---

export interface Site {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SitePush {
  name: string;
  description?: string | null;
  address?: string | null;
  organizationId: string;
}

export interface SiteUpdate {
  name?: string;
  description?: string | null;
  address?: string | null;
}

// --- Rooms ---

export interface Room {
  id: string;
  name: string;
  description: string;
  siteId: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomPush {
  name: string;
  description?: string;
  siteId: string;
  organizationId: string;
}

export interface RoomUpdate {
  name?: string;
  description?: string;
}

// --- Work Roles ---

export interface WorkRole {
  id: number;
  name: string;
  description: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkRolePush {
  name: string;
  description?: string;
  organizationId: string;
}

export interface WorkRoleUpdate {
  name?: string;
  description?: string;
}

export interface WorkRoleDetail extends WorkRole {
  requiredCertifications: Certification[];
  users: UserWorkRole[];
}

// --- Certifications ---

export interface Certification {
  id: number;
  name: string;
  description: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CertificationPush {
  name: string;
  description?: string;
  organizationId: string;
}

export interface CertificationUpdate {
  name?: string;
  description?: string;
}

// --- User Work Roles ---

export interface UserWorkRole {
  id: number;
  userId: string;
  userName: string;
  userEmail: string;
  workRoleId: number;
  workRoleName: string;
  workRoleDescription: string;
  isQualified: boolean;
  notes: string;
  createdAt: string;
}

export interface UserWorkRolePush {
  workRoleId: number;
  isQualified?: boolean;
  notes?: string;
}

export interface UserWorkRoleUpdate {
  isQualified?: boolean;
  notes?: string;
}

// --- User Certifications ---

export interface UserCertification {
  id: number;
  userId: string;
  userName: string;
  certificationId: number;
  certificationName: string;
  certificationDescription: string;
  certificationDate: string | null;
  validUntilDate: string | null;
  createdAt: string;
}

export interface UserCertificationPush {
  certificationId: number;
  certificationDate?: string | null;
  validUntilDate?: string | null;
}

export interface UserCertificationUpdate {
  certificationDate?: string | null;
  validUntilDate?: string | null;
}

// --- Absences ---

export type AbsenceType = 'sick' | 'away' | 'other';

export interface Absence {
  id: number;
  userId: string;
  type: AbsenceType;
  description: string;
  /** First day of the absence (inclusive), ISO date. */
  startDate: string;
  /** Last day of the absence (inclusive), ISO date. */
  endDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface AbsencePush {
  type: AbsenceType;
  description?: string;
  /** ISO date (YYYY-MM-DD). */
  startDate: string;
  /** ISO date (YYYY-MM-DD), inclusive. */
  endDate: string;
}

export type AbsenceUpdate = Partial<AbsencePush>;

// --- Notifications ---

export interface Notification {
  id: number;
  userId: string;
  /** The organization this notification belongs to, if any. */
  organizationId: string | null;
  organizationName: string | null;
  /**
   * Language-neutral key into the backend message catalog, rendered via the
   * `notifications.<key>.title` / `notifications.<key>.body` translations
   * (served by GET /api/v1/locales/:lng).
   */
  messageKey: string;
  /** Structured params interpolated into the message template. */
  params: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

/** Delivery channels a notification can be sent through. */
export type NotificationChannel = 'in_app' | 'email' | 'push';

/**
 * Settings category of a notification type: `general` notifications go to
 * everyone concerned, `management` ones only to event/team managers.
 */
export type NotificationCategory = 'general' | 'management';

/** One per-user toggle: a notification message key on a delivery channel. */
export interface NotificationPreference {
  messageKey: string;
  channel: NotificationChannel;
  enabled: boolean;
  category: NotificationCategory;
}

/** Response of GET /api/v1/users/@me/notification-preferences. */
export interface NotificationPreferencesResponse {
  channels: NotificationChannel[];
  /** Every catalog message key crossed with every channel, in catalog order. */
  preferences: NotificationPreference[];
}

/** Response of GET /api/v1/notifications/mail-status. */
export interface MailStatus {
  /** Whether a mail provider is configured server-side (email delivery on). */
  configured: boolean;
  /** The selected mail provider id, when a valid one is set. */
  provider: string | null;
}

// --- Push subscriptions ---

/** A registered web push endpoint (browser/device) of the current user. */
export interface PushSubscription {
  id: number;
  endpoint: string;
  userAgent: string | null;
  createdAt: string;
}

/** Body of POST /api/v1/users/@me/push-subscriptions (PushSubscription.toJSON()). */
export interface PushSubscriptionPush {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
}

// --- Paginated responses ---

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface PaginatedNotifications extends Paginated<Notification> {
  unreadCount: number;
}

// --- Organization users ---

export interface OrganizationUser {
  id: string;
  name: string;
  email: string;
  description: string;
  isEmployed: boolean;
  isSuspended: boolean;
  isBlocked: boolean;
  state: string;
  createdAt: string;
}

export interface OrganizationUserWorkRole {
  id: number;
  workRoleId: number;
  name: string;
  isQualified: boolean;
}

export interface OrganizationUserTeam {
  id: string;
  name: string;
  isManager: boolean;
}

export interface OrganizationUserListItem extends OrganizationUser {
  workRoles: OrganizationUserWorkRole[];
  teams: OrganizationUserTeam[];
}

// --- Event series management ---

export interface EventSeriesTeam {
  id: string;
  name: string;
}

export interface EventSeriesManagement extends EventSeries {
  organizationId: string;
  organizationName: string;
  siteName: string | null;
  roomName: string | null;
  teams: EventSeriesTeam[];
  /** Title of the series this one was split from, for the continuation badge. */
  splitFromTitle: string | null;
}

export interface EventSeriesConfigUpdate {
  siteId?: string | null;
  roomId?: string | null;
  reserveWholeSite?: boolean;
  teamIds?: string[];
}

export interface EventSeriesListQuery {
  page?: number;
  limit?: number;
  search?: string;
  startFrom?: string;
  startTo?: string;
  siteId?: string;
  roomId?: string;
  teamId?: string;
  hasTeam?: boolean;
  organizationId: string;
}

export interface OccurrenceFilter {
  scope?: 'all' | 'team' | 'mine' | 'involved';
  siteId?: string;
  roomId?: string;
  teamId?: string;
  /** Only occurrences with at least one unfilled work role slot (staffing view). */
  unfilledOnly?: boolean;
  /** Only occurrences with at least one unfilled critical slot (staffing view). */
  criticalOnly?: boolean;
}

// --- Roles and permissions ---

export interface Role {
  id: number;
  name: string;
  description: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoleWithPermissions extends Role {
  permissions: string[];
}

export interface RolePush {
  name: string;
  description?: string;
  permissions?: string[];
}

export interface RoleUpdate {
  name?: string;
  description?: string;
  permissions?: string[];
}

export interface RoleAssignment {
  id: number;
  userId: string;
  roleId: number;
  teamId: string | null;
  userName: string;
  userEmail: string;
  createdAt: string;
}

export interface RoleAssignmentInput {
  userId: string;
  teamId?: string;
}

// --- Table query ---

export interface TableQuery {
  page?: number;
  limit?: number;
  search?: string;
}
