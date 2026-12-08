# Users and permissions

## Permission codes

| Permission | Allows |
|------------|--------|
| `admin` | Full administrative access; bypasses all permission checks |
| `user-management:read` | View users |
| `user-management:write` | Create, update and delete users |
| `role-management:read` | View roles and role assignments |
| `role-management:write` | Create, update and delete roles, and assign them to users |
| `organization:read` | View organization members, teams, sites, rooms and work roles |
| `organization:write` | Edit the details of organizations the user belongs to |
| `events:read` | View event series and their occurrences |
| `events:write` | Create, update and delete event series; manage occurrences, work role slots and comments |
| `team-management:read` | View teams and their members |
| `team-management:write` | Create, update and delete teams; manage team members |
| `site-management:read` / `site-management:write` | View / create, update and delete sites |
| `room-management:read` / `room-management:write` | View / create, update and delete rooms |
| `work-role-management:read` / `work-role-management:write` | View / manage the work role catalog |
| `certification-management:read` / `certification-management:write` | View / manage certifications |

## Roles

Roles belong to an organization. A role grants a set of permission codes and is
assigned to users; an assignment can additionally be scoped to a single team and/or
a single event type. A user's effective permissions are the union of the permissions
of all roles they hold in the organizations they belong to.

Manage roles and their assignments on the Roles page (`/organization/roles`),
which is visible to users with `role-management:read`. Creating, editing and
deleting roles, and assigning or removing users, requires
`role-management:write`. An `Admin` role with the `admin` permission is created
automatically for the first user of an instance. A user's assigned roles are
also shown on their organization profile (`/organization/users/:userId`).

## Team managers

A team member with the manager toggle can manage that specific team (its members,
and the work roles assigned to it on connected event series) even without
organization-wide `team-management` permissions. Creating and deleting teams always
requires organization-wide `team-management:write`.

## User list and profiles

- `/users` and `/users/:userId`: the directory of users and their profiles, including
  work roles, certifications and upcoming event assignments.
- `/organization/users`: organization members, with management controls for users
  holding the required permissions.

## New user approval

When a user logs in for the first time via OAuth, their account is created but they
are not added to any organization. They see a "waiting for approval" page and can
manage their own profile and login methods. Administrators see these pending users
in the "Pending users" section at the top of `/organization/users` (visible with
`user-management:read`) and can approve them with one click, which adds them to the
active organization (`user-management:write` required). The new member then appears
in the organization user list and can be assigned roles on the Roles page.

To skip the approval step on low-sensitivity single-organization instances, set
`AUTO_APPROVE_USERS=true` in the environment. New users are then automatically
added to the single organization on first login. Keep this off when non-public
events (`is_public = false`) must stay hidden from unapproved users, because
organization membership alone grants access to the personal calendar feed.
