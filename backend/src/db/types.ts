import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

export type AuthProvider = 'discord' | 'google' | 'microsoft';

/** First day of the week shown in calendars. */
export type WeekStart = 'sunday' | 'monday';

/** Date format used when displaying dates: year-month-day, month-day-year or day-month-year. */
export type DateFormat = 'ymd' | 'mdy' | 'dmy';

/** Time format used when displaying times: 24-hour or 12-hour clock. */
export type TimeFormat = '24h' | '12h';

export interface Users {
  id: Generated<string>;
  email: string;
  /** Optional contact number in E.164 format (includes the country code). */
  phone_number: Generated<string | null>;
  name: string;
  is_employed: Generated<boolean>;
  is_suspended: Generated<boolean>;
  is_blocked: Generated<boolean>;
  description: Generated<string>;
  state: Generated<string>;
  /** UI language (BCP 47 tag of a supported locale, e.g. 'en-GB'). */
  language: Generated<string>;
  /** First day of the week shown in calendars ('sunday' or 'monday'). */
  week_start: Generated<WeekStart>;
  /** Date format used when displaying dates ('ymd', 'mdy' or 'dmy'). */
  date_format: Generated<DateFormat>;
  /** Time format used when displaying times ('24h' or '12h'). */
  time_format: Generated<TimeFormat>;
  /** Personal iCalendar feed token (NULL until first generated; rotatable). */
  calendar_feed_token: Generated<string | null>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AuthAccounts {
  id: Generated<number>;
  user_id: string;
  provider: AuthProvider;
  provider_account_id: string;
  access_token: string | null;
  refresh_token: string | null;
  expires_in: number | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AccessTokens {
  id: Generated<number>;
  user_id: string;
  token: string;
  user_agent: Generated<string>;
  created_at: Generated<Date>;
  last_used_at: Generated<Date>;
}

export interface Records {
  id: Generated<number>;
  user_id: string;
  created_at: Generated<Date>;
  type: string;
  parameters: Record<string, unknown> | null;
}

export interface Permissions {
  id: Generated<number>;
  code: string;
  description: Generated<string>;
  created_at: Generated<Date>;
}

export interface Roles {
  id: Generated<number>;
  organization_id: string;
  name: string;
  description: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RolePermissions {
  id: Generated<number>;
  role_id: number;
  permission_id: number;
  created_at: Generated<Date>;
}

export interface UserRoles {
  id: Generated<number>;
  user_id: string;
  role_id: number;
  team_id: string | null;
  created_at: Generated<Date>;
}

export interface Organizations {
  id: Generated<string>;
  name: string;
  description: Generated<string>;
  default_timezone: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserOrganizations {
  id: Generated<number>;
  user_id: string;
  organization_id: string;
  created_at: Generated<Date>;
}

/** The purpose of a team: a plain group, an event-organizing team, or a role roster. */
export interface Teams {
  id: Generated<string>;
  name: string;
  description: Generated<string>;
  /** Designated team leader (NULL = none). */
  team_leader_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  organization_id: string;
}

/** Work roles assigned to a team (many-to-many). */
export interface TeamWorkRoles {
  id: Generated<number>;
  team_id: string;
  work_role_id: number;
  created_at: Generated<Date>;
}

export interface TeamMembers {
  id: Generated<number>;
  team_id: string;
  user_id: string;
  /** When true, the member can manage this specific team without org-wide team-management permissions. */
  is_manager: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface Sites {
  id: Generated<string>;
  name: string;
  /** Optional description of the site (a building, park, or other place). */
  description: string | null;
  /** Optional postal address of the site. */
  address: string | null;
  organization_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Rooms {
  id: Generated<string>;
  name: string;
  description: Generated<string>;
  /** The site this room belongs to. */
  site_id: string;
  organization_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WorkRoles {
  id: Generated<number>;
  name: string;
  description: Generated<string>;
  organization_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Certifications {
  id: Generated<number>;
  name: string;
  description: Generated<string>;
  organization_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserWorkRoles {
  id: Generated<number>;
  user_id: string;
  work_role_id: number;
  is_qualified: Generated<boolean>;
  notes: Generated<string>;
  created_at: Generated<Date>;
}

export interface UserCertifications {
  id: Generated<number>;
  user_id: string;
  certification_id: number;
  certification_date: Date | null;
  valid_until_date: Date | null;
  created_at: Generated<Date>;
}

export interface CertificationWorkRoles {
  id: Generated<number>;
  work_role_id: number;
  certification_id: number;
  created_at: Generated<Date>;
}

export type AbsenceType = 'sick' | 'away' | 'other';

/** A personal absence period (sick leave, vacation, ...). Dates are inclusive calendar days. */
export interface Absences {
  id: Generated<number>;
  user_id: string;
  type: AbsenceType;
  description: Generated<string>;
  /** First day of the absence (inclusive). */
  start_date: Date;
  /** Last day of the absence (inclusive). */
  end_date: Date;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Notifications {
  id: Generated<number>;
  user_id: string;
  /** The organization this notification belongs to, if any. */
  organization_id: string | null;
  /** Key into the backend notification message catalog (see src/i18n). */
  message_key: string;
  /** Structured interpolation params for the message template (jsonb). */
  params: Generated<Record<string, unknown>>;
  /** Optional idempotency key; unique per user when non-null (job-generated notifications). */
  dedup_key: string | null;
  is_read: Generated<boolean>;
  created_at: Generated<Date>;
}

export type NotificationChannel = 'in_app' | 'email' | 'push';

export interface NotificationPreferences {
  user_id: string;
  /** Key into the backend notification message catalog (see src/i18n). */
  message_key: string;
  /** Delivery channel this preference applies to. */
  channel: NotificationChannel;
  enabled: boolean;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** A browser/device web push endpoint registered by a user. */
export interface PushSubscriptions {
  id: Generated<number>;
  user_id: string;
  /** Push service endpoint URL; unique across all users. */
  endpoint: string;
  /** Client public key (PushSubscription.keys.p256dh). */
  p256dh: string;
  /** Client auth secret (PushSubscription.keys.auth). */
  auth: string;
  user_agent: string | null;
  created_at: Generated<Date>;
}

export interface Calendars {
  id: Generated<string>;
  name: string;
  google_calendar_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  organization_id: string;
}

export interface EventSeriesTable {
  id: Generated<number>;
  title: string;
  description: string | null;
  calendar_id: string;
  /** The site the event is assigned to (nullable). */
  site_id: string | null;
  /** The specific room within the site (nullable). */
  room_id: string | null;
  /** When true and a site is assigned without a room, the whole site is reserved. */
  reserve_whole_site: Generated<boolean>;
  start: Date;
  duration_minutes: number;
  is_all_day: Generated<boolean>;
  rrule: string | null;
  timezone: Generated<string>;
  is_visible: Generated<boolean>;
  /** Public series are exposed through the unauthenticated public calendar feed of their organization. */
  is_public: Generated<boolean>;
  /** The series this one was split from ("this and all following"), if any. */
  split_from_series_id: number | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface EventSeriesTeams {
  id: Generated<number>;
  event_series_id: number;
  team_id: string;
  created_at: Generated<Date>;
}

export interface EventOccurrences {
  id: Generated<number>;
  event_series_id: number;
  /** The original occurrence start in the series (stable identity). */
  occurrence_start: Date;
  /** Whether this occurrence is cancelled. */
  is_cancelled: Generated<boolean>;
  /** Rescheduled start, if any. */
  override_start: Date | null;
  /** Rescheduled end, if any. */
  override_end: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface EventWorkRoles {
  id: Generated<number>;
  event_series_id: number;
  /** NULL = parent (series-level) slot; non-NULL = inherited occurrence slot. */
  event_occurrence_id: number | null;
  /** Which parent slot this occurrence slot was inherited from. */
  inherited_from_work_role_id: number | null;
  title: string;
  description: Generated<string>;
  /** Whether this slot must be filled for the event to proceed. */
  is_critical: Generated<boolean>;
  /** The work role this slot is for, if linked to the work role catalog. */
  work_role_id: number | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface EventWorkRoleAssignments {
  id: Generated<number>;
  event_work_role_id: number;
  user_id: string;
  created_at: Generated<Date>;
}

export interface EventInfoSlots {
  id: Generated<number>;
  event_series_id: number;
  /** NULL = parent (series-level) info slot; non-NULL = inherited occurrence slot. */
  event_occurrence_id: number | null;
  /** Which parent info slot this occurrence slot was inherited from. */
  inherited_from_info_slot_id: number | null;
  title: string;
  description: Generated<string>;
  /** The filled text; NULL = not filled yet. On parent slots it is the default copied to occurrences. */
  value: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface EventComments {
  id: Generated<number>;
  event_series_id: number;
  /** NULL = series-wide comment; non-NULL = scoped to one occurrence. */
  event_occurrence_id: number | null;
  user_id: string;
  body: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** What an attachment is attached to. Event occurrence ids are numeric but stored as text. */
export type AttachmentEntityType =
  | 'organization'
  | 'team'
  | 'event_series'
  | 'event_occurrence'
  | 'user'
  | 'work_role';

/** 'file' = regular attachment, 'avatar' = profile picture (one per user). */
export type AttachmentKind = 'file' | 'avatar';

export interface Attachments {
  id: Generated<string>;
  /** The organization of the attached entity; NULL only for user avatars. */
  organization_id: string | null;
  entity_type: AttachmentEntityType;
  entity_id: string;
  kind: Generated<AttachmentKind>;
  filename: string;
  content_type: string;
  size_bytes: number;
  /** Object key in the S3 bucket. */
  storage_key: string;
  /** For avatars: object key of the scaled-down thumbnail (NULL otherwise). */
  thumbnail_key: string | null;
  uploaded_by: string;
  created_at: Generated<Date>;
}

export interface Database {
  users: Users;
  auth_accounts: AuthAccounts;
  access_tokens: AccessTokens;
  records: Records;
  permissions: Permissions;
  roles: Roles;
  role_permissions: RolePermissions;
  user_roles: UserRoles;
  organizations: Organizations;
  user_organizations: UserOrganizations;
  teams: Teams;
  team_members: TeamMembers;
  team_work_roles: TeamWorkRoles;
  sites: Sites;
  rooms: Rooms;
  work_roles: WorkRoles;
  certifications: Certifications;
  user_work_roles: UserWorkRoles;
  user_certifications: UserCertifications;
  certification_work_roles: CertificationWorkRoles;
  absences: Absences;
  notifications: Notifications;
  notification_preferences: NotificationPreferences;
  push_subscriptions: PushSubscriptions;
  calendars: Calendars;
  event_series: EventSeriesTable;
  event_series_teams: EventSeriesTeams;
  event_occurrences: EventOccurrences;
  event_work_roles: EventWorkRoles;
  event_work_role_assignments: EventWorkRoleAssignments;
  event_info_slots: EventInfoSlots;
  event_comments: EventComments;
  attachments: Attachments;
}

export type User = Selectable<Users>;
export type NewUser = Insertable<Users>;
export type UserUpdate = Updateable<Users>;

export type AuthAccount = Selectable<AuthAccounts>;
export type NewAuthAccount = Insertable<AuthAccounts>;
export type AuthAccountUpdate = Updateable<AuthAccounts>;

export type AccessToken = Selectable<AccessTokens>;
export type NewAccessToken = Insertable<AccessTokens>;

export type Permission = Selectable<Permissions>;
export type NewPermission = Insertable<Permissions>;

export type Role = Selectable<Roles>;
export type NewRole = Insertable<Roles>;
export type RoleUpdate = Updateable<Roles>;

export type RolePermission = Selectable<RolePermissions>;
export type NewRolePermission = Insertable<RolePermissions>;

export type UserRole = Selectable<UserRoles>;
export type NewUserRole = Insertable<UserRoles>;

export type Organization = Selectable<Organizations>;
export type NewOrganization = Insertable<Organizations>;

export type Team = Selectable<Teams>;
export type NewTeam = Insertable<Teams>;
export type TeamUpdate = Updateable<Teams>;

export type TeamMember = Selectable<TeamMembers>;
export type NewTeamMember = Insertable<TeamMembers>;

export type TeamWorkRole = Selectable<TeamWorkRoles>;
export type NewTeamWorkRole = Insertable<TeamWorkRoles>;

export type Site = Selectable<Sites>;
export type NewSite = Insertable<Sites>;
export type SiteUpdate = Updateable<Sites>;

export type Room = Selectable<Rooms>;
export type NewRoom = Insertable<Rooms>;
export type RoomUpdate = Updateable<Rooms>;

export type WorkRole = Selectable<WorkRoles>;
export type NewWorkRole = Insertable<WorkRoles>;
export type WorkRoleUpdate = Updateable<WorkRoles>;

export type Certification = Selectable<Certifications>;
export type NewCertification = Insertable<Certifications>;
export type CertificationUpdate = Updateable<Certifications>;

export type UserWorkRole = Selectable<UserWorkRoles>;
export type NewUserWorkRole = Insertable<UserWorkRoles>;
export type UserWorkRoleUpdate = Updateable<UserWorkRoles>;

export type UserCertification = Selectable<UserCertifications>;
export type NewUserCertification = Insertable<UserCertifications>;
export type UserCertificationUpdate = Updateable<UserCertifications>;

export type CertificationWorkRole = Selectable<CertificationWorkRoles>;
export type NewCertificationWorkRole = Insertable<CertificationWorkRoles>;

export type Absence = Selectable<Absences>;
export type NewAbsence = Insertable<Absences>;
export type AbsenceUpdate = Updateable<Absences>;

export type Notification = Selectable<Notifications>;
export type NewNotification = Insertable<Notifications>;
export type NotificationUpdate = Updateable<Notifications>;

export type PushSubscriptionRow = Selectable<PushSubscriptions>;
export type NewPushSubscription = Insertable<PushSubscriptions>;

export type Calendar = Selectable<Calendars>;
export type NewCalendar = Insertable<Calendars>;

export type EventSeries = Selectable<EventSeriesTable>;
export type NewEventSeries = Insertable<EventSeriesTable>;
export type EventSeriesUpdate = Updateable<EventSeriesTable>;

export type EventSeriesTeam = Selectable<EventSeriesTeams>;
export type NewEventSeriesTeam = Insertable<EventSeriesTeams>;

export type EventOccurrenceRow = Selectable<EventOccurrences>;
export type NewEventOccurrenceRow = Insertable<EventOccurrences>;

export type EventWorkRole = Selectable<EventWorkRoles>;
export type NewEventWorkRole = Insertable<EventWorkRoles>;
export type EventWorkRoleUpdate = Updateable<EventWorkRoles>;

export type EventWorkRoleAssignment = Selectable<EventWorkRoleAssignments>;
export type NewEventWorkRoleAssignment = Insertable<EventWorkRoleAssignments>;

export type EventInfoSlot = Selectable<EventInfoSlots>;
export type NewEventInfoSlot = Insertable<EventInfoSlots>;
export type EventInfoSlotUpdate = Updateable<EventInfoSlots>;

export type EventComment = Selectable<EventComments>;
export type NewEventComment = Insertable<EventComments>;
export type EventCommentUpdate = Updateable<EventComments>;

export type Attachment = Selectable<Attachments>;
export type NewAttachment = Insertable<Attachments>;
