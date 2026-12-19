import type { MigrationBuilder } from 'node-pg-migrate';
// The .ts extension is required: node-pg-migrate loads migrations with a
// native import(), which does not map .js specifiers to .ts files.
import { PERMISSION_DEFINITIONS } from '../src/permissions.ts';

export async function up(pgm: MigrationBuilder): Promise<void> {
  // Users
  pgm.createTable('users', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    email: { type: 'text', notNull: true, unique: true },
    // Optional contact number in E.164 format (includes the country code).
    phone_number: { type: 'text' },
    name: { type: 'text', notNull: true },
    is_employed: { type: 'boolean', notNull: true, default: false },
    is_suspended: { type: 'boolean', notNull: true, default: false },
    is_blocked: { type: 'boolean', notNull: true, default: false },
    description: { type: 'text', notNull: true, default: '' },
    state: { type: 'text', notNull: true, default: 'active' },
    // UI language of the user (BCP 47 tag of a supported locale).
    language: { type: 'text', notNull: true, default: 'en-GB' },
    // First day of the week shown in calendars.
    week_start: { type: 'text', notNull: true, default: 'sunday' },
    // Date format used when displaying dates.
    date_format: { type: 'text', notNull: true, default: 'ymd' },
    // Time format used when displaying times: 24-hour or 12-hour clock.
    time_format: { type: 'text', notNull: true, default: '24h' },
    // Personal iCalendar feed token: authorizes the calendar feed endpoint
    // (calendar clients cannot send headers, so the token travels in the URL).
    // NULL until first generated; rotated from the account settings.
    calendar_feed_token: { type: 'text', unique: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'users',
    'users_week_start_check',
    "CHECK (week_start IN ('sunday', 'monday'))",
  );
  pgm.addConstraint(
    'users',
    'users_date_format_check',
    "CHECK (date_format IN ('ymd', 'mdy', 'dmy'))",
  );
  pgm.addConstraint('users', 'users_time_format_check', "CHECK (time_format IN ('24h', '12h'))");

  // Authentication accounts (one user can have accounts from multiple providers)
  pgm.createTable('auth_accounts', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    provider: { type: 'text', notNull: true },
    provider_account_id: { type: 'text', notNull: true },
    access_token: { type: 'text' },
    refresh_token: { type: 'text' },
    expires_in: { type: 'integer' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'auth_accounts',
    'auth_accounts_provider_check',
    "CHECK (provider IN ('discord', 'google', 'microsoft'))",
  );
  pgm.addConstraint(
    'auth_accounts',
    'auth_accounts_provider_account_unique',
    'UNIQUE(provider, provider_account_id)',
  );
  pgm.createIndex('auth_accounts', 'user_id');

  // Access tokens
  pgm.createTable('access_tokens', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    token: { type: 'text', notNull: true, unique: true },
    user_agent: { type: 'text', notNull: true, default: '' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    // Updated (throttled) on every authenticated request; shown on the
    // account page's device list as "last active".
    last_used_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Records
  pgm.createTable('records', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    type: { type: 'text', notNull: true },
    parameters: { type: 'jsonb' },
  });

  // Permissions (defined by the system; see backend/src/permissions.ts)
  pgm.createTable('permissions', {
    id: { type: 'serial', primaryKey: true },
    code: { type: 'text', notNull: true, unique: true },
    description: { type: 'text', notNull: true, default: '' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Initial permission set, generated from the registry in
  // backend/src/permissions.ts so the migration and the `seed:permissions`
  // script always agree.
  const permissionValues = PERMISSION_DEFINITIONS.map(
    definition => `('${definition.code}', '${definition.description.replaceAll("'", "''")}')`,
  ).join(',\n    ');
  pgm.sql(`INSERT INTO permissions (code, description) VALUES
    ${permissionValues}
    ON CONFLICT (code) DO NOTHING`);

  // Organizations
  pgm.createTable('organizations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    // Default IANA timezone for the organization; new event series inherit it.
    default_timezone: { type: 'text', notNull: true, default: 'UTC' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // User organizations
  pgm.createTable('user_organizations', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'user_organizations',
    'user_organizations_user_org_unique',
    'UNIQUE(user_id, organization_id)',
  );

  // Teams. A team is a plain group of people. One or more work roles and one
  // or more event series can be assigned to a team via the `team_work_roles`
  // and `event_series_teams` join tables (created below, once `work_roles`
  // and `event_series` exist).
  pgm.createTable('teams', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    team_leader_id: { type: 'uuid', references: 'users', onDelete: 'SET NULL' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
  });

  // Team members: users belonging to a team. `is_manager` marks members who
  // can manage this specific team (edit it, manage its members) without
  // holding the organization-wide team-management permissions.
  pgm.createTable('team_members', {
    id: { type: 'serial', primaryKey: true },
    team_id: { type: 'uuid', notNull: true, references: 'teams', onDelete: 'CASCADE' },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    is_manager: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('team_members', 'team_members_team_user_unique', 'UNIQUE(team_id, user_id)');
  pgm.createIndex('team_members', 'user_id');

  // Sites (organization-scoped physical locations: buildings, parks, etc.)
  pgm.createTable('sites', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    description: { type: 'text' },
    address: { type: 'text' },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('sites', 'organization_id');

  // Rooms (organization-scoped rooms within a site where events take place)
  pgm.createTable('rooms', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    site_id: {
      type: 'uuid',
      notNull: true,
      references: 'sites',
      onDelete: 'CASCADE',
    },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('rooms', 'organization_id');
  pgm.createIndex('rooms', 'site_id');

  // Work roles (organization-scoped roles, e.g. "Cook", "AV Technician")
  pgm.createTable('work_roles', {
    id: { type: 'serial', primaryKey: true },
    name: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('work_roles', 'organization_id');

  // Team to work roles (many-to-many: work roles assigned to a team)
  pgm.createTable('team_work_roles', {
    id: { type: 'serial', primaryKey: true },
    team_id: { type: 'uuid', notNull: true, references: 'teams', onDelete: 'CASCADE' },
    work_role_id: {
      type: 'integer',
      notNull: true,
      references: 'work_roles',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'team_work_roles',
    'team_work_roles_team_work_role_unique',
    'UNIQUE(team_id, work_role_id)',
  );
  pgm.createIndex('team_work_roles', 'work_role_id');

  // Certifications (organization-scoped, e.g. "First Aid Certificate")
  pgm.createTable('certifications', {
    id: { type: 'serial', primaryKey: true },
    name: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('certifications', 'organization_id');

  // User work roles: links users to work roles they are willing/qualified to fill.
  pgm.createTable('user_work_roles', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    work_role_id: {
      type: 'integer',
      notNull: true,
      references: 'work_roles',
      onDelete: 'CASCADE',
    },
    is_qualified: { type: 'boolean', notNull: true, default: false },
    notes: { type: 'text', notNull: true, default: '' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'user_work_roles',
    'user_work_roles_user_role_unique',
    'UNIQUE(user_id, work_role_id)',
  );
  pgm.createIndex('user_work_roles', 'user_id');
  pgm.createIndex('user_work_roles', 'work_role_id');

  // User certifications: links users to certifications they hold.
  pgm.createTable('user_certifications', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    certification_id: {
      type: 'integer',
      notNull: true,
      references: 'certifications',
      onDelete: 'CASCADE',
    },
    certification_date: { type: 'date' },
    valid_until_date: { type: 'date' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'user_certifications',
    'user_certifications_user_cert_unique',
    'UNIQUE(user_id, certification_id)',
  );
  pgm.createIndex('user_certifications', 'user_id');
  pgm.createIndex('user_certifications', 'certification_id');

  // Certification work roles: links certifications to work roles. A linked
  // certification is considered mandatory for that work role.
  pgm.createTable('certification_work_roles', {
    id: { type: 'serial', primaryKey: true },
    work_role_id: {
      type: 'integer',
      notNull: true,
      references: 'work_roles',
      onDelete: 'CASCADE',
    },
    certification_id: {
      type: 'integer',
      notNull: true,
      references: 'certifications',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'certification_work_roles',
    'certification_work_roles_role_cert_unique',
    'UNIQUE(work_role_id, certification_id)',
  );
  pgm.createIndex('certification_work_roles', 'work_role_id');
  pgm.createIndex('certification_work_roles', 'certification_id');

  // Absences: a personal period during which a user is not available (e.g.
  // sick leave or vacation). `start_date` and `end_date` are inclusive
  // calendar days. When an absence overlaps an event occurrence the user is
  // assigned to, the assignment is removed and the event's managers are
  // notified.
  pgm.createTable('absences', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    type: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    /** First day of the absence (inclusive). */
    start_date: { type: 'date', notNull: true },
    /** Last day of the absence (inclusive). */
    end_date: { type: 'date', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('absences', 'absences_type_check', "CHECK (type IN ('sick', 'away', 'other'))");
  pgm.addConstraint('absences', 'absences_date_range_valid', 'CHECK (end_date >= start_date)');
  pgm.createIndex('absences', 'user_id');

  // Notifications (per-user). The message is stored language-neutrally as a
  // key into the backend message catalog plus structured params; it is
  // rendered per recipient (users.language) at read time in the app and at
  // send time for email/push.
  pgm.createTable('notifications', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    // The organization this notification belongs to, if any (null for purely
    // personal notifications).
    organization_id: { type: 'uuid', references: 'organizations', onDelete: 'SET NULL' },
    message_key: { type: 'text', notNull: true },
    params: { type: 'jsonb', notNull: true, default: '{}' },
    // Optional idempotency key for job-generated notifications (e.g. the
    // unfilled-critical-slot alert): a non-null value may exist only once per
    // user, so re-running the job does not duplicate the notification.
    dedup_key: { type: 'text' },
    is_read: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('notifications', 'user_id');
  pgm.createIndex('notifications', 'organization_id');
  // NULL dedup keys are distinct, so only non-null keys are deduplicated.
  pgm.createIndex('notifications', ['user_id', 'dedup_key'], {
    unique: true,
    name: 'notifications_user_dedup_key_unique',
  });

  // Per-user notification preferences: one row per (user, message key,
  // delivery channel) that the user has explicitly changed. Rows absent from
  // this table use the channel's default (see notification-service).
  pgm.createTable('notification_preferences', {
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    message_key: { type: 'text', notNull: true },
    channel: { type: 'text', notNull: true },
    enabled: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'notification_preferences',
    'notification_preferences_channel_check',
    "CHECK (channel IN ('in_app', 'email', 'push'))",
  );
  pgm.addConstraint(
    'notification_preferences',
    'notification_preferences_user_message_channel_key',
    'PRIMARY KEY (user_id, message_key, channel)',
  );

  // Web push subscriptions (one row per browser/device endpoint). Endpoints
  // are unique across all users; registering the same endpoint again (e.g. the
  // same browser after a logout) re-points it at the current user.
  pgm.createTable('push_subscriptions', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    endpoint: { type: 'text', notNull: true, unique: true },
    p256dh: { type: 'text', notNull: true },
    auth: { type: 'text', notNull: true },
    user_agent: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('push_subscriptions', 'user_id');

  // Calendars
  pgm.createTable('calendars', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    google_calendar_id: { type: 'text', unique: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
  });

  // Roles (organization-specific)
  pgm.createTable('roles', {
    id: { type: 'serial', primaryKey: true },
    organization_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    name: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('roles', 'organization_id');

  // Permissions granted to roles
  pgm.createTable('role_permissions', {
    id: { type: 'serial', primaryKey: true },
    role_id: { type: 'integer', notNull: true, references: 'roles', onDelete: 'CASCADE' },
    permission_id: {
      type: 'integer',
      notNull: true,
      references: 'permissions',
      onDelete: 'CASCADE',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'role_permissions',
    'role_permissions_role_permission_unique',
    'UNIQUE(role_id, permission_id)',
  );
  pgm.createIndex('role_permissions', 'permission_id');

  // User roles (assignments can be scoped to a team)
  pgm.createTable('user_roles', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    role_id: { type: 'integer', notNull: true, references: 'roles', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', references: 'teams', onDelete: 'CASCADE' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'user_roles',
    'user_roles_user_role_scope_unique',
    'UNIQUE NULLS NOT DISTINCT (user_id, role_id, team_id)',
  );
  pgm.createIndex('user_roles', 'team_id');

  // Event series: a single event or an rrule-based recurring series.
  //
  // `rrule` holds the canonical RRULE property (e.g. "RRULE:FREQ=WEEKLY;BYDAY=MO")
  // serialized by the rrule library. NULL means the series is a single,
  // non-repeating event. Occurrences are expanded on demand from `start`,
  // `duration_minutes`, `rrule` and `timezone`, so a series can repeat
  // arbitrarily far into the future (years, indefinitely) without
  // materializing one row per occurrence.
  pgm.createTable('event_series', {
    id: { type: 'serial', primaryKey: true },
    title: { type: 'text', notNull: true },
    description: { type: 'text' },
    calendar_id: { type: 'uuid', notNull: true, references: 'calendars', onDelete: 'CASCADE' },
    site_id: { type: 'uuid', references: 'sites', onDelete: 'SET NULL' },
    room_id: { type: 'uuid', references: 'rooms', onDelete: 'SET NULL' },
    reserve_whole_site: { type: 'boolean', notNull: true, default: false },
    start: { type: 'timestamptz', notNull: true },
    duration_minutes: { type: 'integer', notNull: true, default: 60 },
    is_all_day: { type: 'boolean', notNull: true, default: false },
    rrule: { type: 'text' },
    timezone: { type: 'text', notNull: true, default: 'UTC' },
    is_visible: { type: 'boolean', notNull: true, default: true },
    // Public series are exposed through the unauthenticated public calendar
    // feed of their organization.
    is_public: { type: 'boolean', notNull: true, default: false },
    // Links a series created by "edit/reschedule this and all following"
    // (split) to the original series it continues. NULL for original series.
    split_from_series_id: {
      type: 'integer',
      references: 'event_series',
      onDelete: 'SET NULL',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'event_series',
    'event_series_duration_positive',
    'CHECK (duration_minutes > 0)',
  );
  pgm.createIndex('event_series', 'calendar_id');
  pgm.createIndex('event_series', 'start');
  pgm.createIndex('event_series', 'site_id');
  pgm.createIndex('event_series', 'room_id');
  pgm.createIndex('event_series', 'split_from_series_id');

  // Event series to teams (many-to-many: teams assigned to an event series)
  pgm.createTable('event_series_teams', {
    id: { type: 'serial', primaryKey: true },
    event_series_id: {
      type: 'integer',
      notNull: true,
      references: 'event_series',
      onDelete: 'CASCADE',
    },
    team_id: { type: 'uuid', notNull: true, references: 'teams', onDelete: 'CASCADE' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'event_series_teams',
    'event_series_teams_series_team_unique',
    'UNIQUE(event_series_id, team_id)',
  );
  pgm.createIndex('event_series_teams', 'team_id');

  // Event occurrences: a materialized instance of an event series with a
  // stable ID. Occurrences are materialized on write (when a slot, comment,
  // or cancel/reschedule is attached), so every instance that has attached
  // data has a permanent, URL-safe identifier that does not change when the
  // occurrence is rescheduled. `is_cancelled` / `override_start` /
  // `override_end` carry the per-occurrence cancel/reschedule state.
  pgm.createTable('event_occurrences', {
    id: { type: 'serial', primaryKey: true },
    event_series_id: {
      type: 'integer',
      notNull: true,
      references: 'event_series',
      onDelete: 'CASCADE',
    },
    occurrence_start: { type: 'timestamptz', notNull: true },
    is_cancelled: { type: 'boolean', notNull: true, default: false },
    override_start: { type: 'timestamptz' },
    override_end: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'event_occurrences',
    'event_occurrences_series_occurrence_unique',
    'UNIQUE(event_series_id, occurrence_start)',
  );
  pgm.addConstraint(
    'event_occurrences',
    'event_occurrences_override_valid',
    'CHECK (override_end IS NULL OR override_start IS NULL OR override_end > override_start)',
  );
  pgm.createIndex('event_occurrences', 'event_series_id');

  // Event work role slots that need to be staffed. `event_occurrence_id`
  // NULL means the slot belongs to the series (the parent template, managed
  // from event management); a non-NULL value scopes the slot to a single
  // materialized occurrence (inherited from the parent on materialization).
  // `inherited_from_work_role_id` tracks which parent slot an occurrence slot
  // was copied from, so re-importing never duplicates. `is_critical` marks a
  // slot that must be filled for the event to proceed; `work_role_id` links
  // the slot to a work role from the catalog.
  pgm.createTable('event_work_roles', {
    id: { type: 'serial', primaryKey: true },
    event_series_id: {
      type: 'integer',
      notNull: true,
      references: 'event_series',
      onDelete: 'CASCADE',
    },
    event_occurrence_id: {
      type: 'integer',
      references: 'event_occurrences',
      onDelete: 'CASCADE',
    },
    inherited_from_work_role_id: {
      type: 'integer',
      references: 'event_work_roles',
      onDelete: 'SET NULL',
    },
    title: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    is_critical: { type: 'boolean', notNull: true, default: false },
    work_role_id: {
      type: 'integer',
      references: 'work_roles',
      onDelete: 'SET NULL',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('event_work_roles', 'event_series_id');
  pgm.createIndex('event_work_roles', 'work_role_id');
  pgm.createIndex('event_work_roles', 'event_occurrence_id');
  pgm.createIndex('event_work_roles', 'inherited_from_work_role_id');

  // Event work role slot assignments: users assigned to a work role slot.
  pgm.createTable('event_work_role_assignments', {
    id: { type: 'serial', primaryKey: true },
    event_work_role_id: {
      type: 'integer',
      notNull: true,
      references: 'event_work_roles',
      onDelete: 'CASCADE',
    },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'event_work_role_assignments',
    'event_work_role_assignments_work_role_user_unique',
    'UNIQUE(event_work_role_id, user_id)',
  );
  pgm.createIndex('event_work_role_assignments', 'user_id');

  // Event info slots: form-like text fields on an event series. Rows with
  // `event_occurrence_id` NULL are the parent template (managed from event
  // management); materialization/import copies them to occurrence-level rows
  // tracked by `inherited_from_info_slot_id`. Only the occurrence copy's
  // `value` may be edited - info slots are never added or deleted per
  // occurrence. On parent rows `value` acts as the default copied to
  // occurrences.
  pgm.createTable('event_info_slots', {
    id: { type: 'serial', primaryKey: true },
    event_series_id: {
      type: 'integer',
      notNull: true,
      references: 'event_series',
      onDelete: 'CASCADE',
    },
    event_occurrence_id: {
      type: 'integer',
      references: 'event_occurrences',
      onDelete: 'CASCADE',
    },
    inherited_from_info_slot_id: {
      type: 'integer',
      references: 'event_info_slots',
      onDelete: 'SET NULL',
    },
    title: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true, default: '' },
    value: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('event_info_slots', 'event_series_id');
  pgm.createIndex('event_info_slots', 'event_occurrence_id');
  pgm.createIndex('event_info_slots', 'inherited_from_info_slot_id');
  // One occurrence-level copy per parent slot (parent rows have NULL
  // occurrence_id and are unaffected by the unique constraint).
  pgm.createIndex('event_info_slots', ['event_occurrence_id', 'inherited_from_info_slot_id'], {
    unique: true,
    name: 'event_info_slots_occurrence_inherited_unique',
  });

  // Event comments: comments on a whole series (`event_occurrence_id` NULL)
  // or on a single materialized occurrence of it.
  pgm.createTable('event_comments', {
    id: { type: 'serial', primaryKey: true },
    event_series_id: {
      type: 'integer',
      notNull: true,
      references: 'event_series',
      onDelete: 'CASCADE',
    },
    event_occurrence_id: {
      type: 'integer',
      references: 'event_occurrences',
      onDelete: 'CASCADE',
    },
    user_id: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    body: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('event_comments', 'event_series_id');
  pgm.createIndex('event_comments', 'event_occurrence_id');

  // Indexes
  pgm.createIndex('users', 'state');
  pgm.createIndex('access_tokens', 'user_id');
  pgm.createIndex('teams', 'organization_id');
  pgm.createIndex('teams', 'team_leader_id');
  pgm.createIndex('event_series', 'title');

  // Attachments stored in S3-compatible object storage. The metadata lives
  // here; the blob itself lives in the configured bucket under storage_key.
  pgm.createTable('attachments', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    // The organization the attached entity belongs to. NULL only for user
    // avatars (kind = 'avatar'), which are global to the user, not to an org.
    organization_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    // What the attachment is attached to: organization | team | event_series
    // | event_occurrence | user | work_role. event_occurrence ids are numeric.
    entity_type: { type: 'text', notNull: true },
    entity_id: { type: 'text', notNull: true },
    // 'file' = regular attachment, 'avatar' = profile picture (one per user).
    kind: { type: 'text', notNull: true, default: 'file' },
    filename: { type: 'text', notNull: true },
    content_type: { type: 'text', notNull: true },
    size_bytes: { type: 'integer', notNull: true },
    // Object key in the S3 bucket.
    storage_key: { type: 'text', notNull: true, unique: true },
    // For avatars: object key of the scaled-down thumbnail served to clients
    // (NULL for regular files and when thumbnailing failed).
    thumbnail_key: { type: 'text' },
    uploaded_by: { type: 'uuid', notNull: true, references: 'users', onDelete: 'CASCADE' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint(
    'attachments',
    'attachments_entity_type_check',
    "CHECK (entity_type IN ('organization', 'team', 'event_series', 'event_occurrence', 'user', 'work_role'))",
  );
  pgm.addConstraint('attachments', 'attachments_kind_check', "CHECK (kind IN ('file', 'avatar'))");
  pgm.addConstraint(
    'attachments',
    'attachments_org_for_non_user_check',
    "CHECK (organization_id IS NOT NULL OR entity_type = 'user')",
  );
  // At most one avatar per user.
  pgm.createIndex('attachments', ['entity_id'], {
    name: 'attachments_user_avatar_unique',
    unique: true,
    where: "kind = 'avatar' AND entity_type = 'user'",
  });
  pgm.createIndex('attachments', ['organization_id', 'entity_type', 'entity_id']);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('attachments');
  pgm.dropTable('event_comments');
  pgm.dropTable('event_info_slots');
  pgm.dropTable('event_work_role_assignments');
  pgm.dropTable('event_work_roles');
  pgm.dropTable('event_occurrences');
  pgm.dropTable('event_series_teams');
  pgm.dropTable('event_series');
  pgm.dropTable('team_work_roles');
  pgm.dropTable('user_roles');
  pgm.dropTable('role_permissions');
  pgm.dropTable('roles');
  pgm.dropTable('calendars');
  pgm.dropTable('absences');
  pgm.dropTable('push_subscriptions');
  pgm.dropTable('notification_preferences');
  pgm.dropTable('notifications');
  pgm.dropTable('certification_work_roles');
  pgm.dropTable('user_certifications');
  pgm.dropTable('user_work_roles');
  pgm.dropTable('certifications');
  pgm.dropTable('work_roles');
  pgm.dropTable('rooms');
  pgm.dropTable('sites');
  pgm.dropTable('team_members');
  pgm.dropTable('teams');
  pgm.dropTable('user_organizations');
  pgm.dropTable('organizations');
  pgm.dropTable('permissions');
  pgm.dropTable('records');
  pgm.dropTable('access_tokens');
  pgm.dropTable('auth_accounts');
  pgm.dropTable('users');
}
