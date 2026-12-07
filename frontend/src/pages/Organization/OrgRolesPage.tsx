import {
  Alert,
  Badge,
  Box,
  Button,
  Center,
  Collapse,
  Group,
  Loader,
  Modal,
  MultiSelect,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { skipToken } from '@reduxjs/toolkit/query/react';
import { IconChevronDown } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getApiErrorMessage,
  useAssignRoleMutation,
  useCreateRoleMutation,
  useDeleteRoleMutation,
  useGetRoleAssignmentsQuery,
  useGetRolesQuery,
  useGetUserListQuery,
  useUnassignRoleMutation,
  useUpdateRoleMutation,
} from '../../api/index.js';
import { QueryError } from '../../components/QueryState/index.js';
import { useAppSelector } from '../../hooks/redux.js';
import { usePermissions } from '../../hooks/use-permissions.js';
import {
  selectActiveOrganizationId,
  selectIsOrganizationLoaded,
  selectOrganizationsError,
} from '../../store/organization-slice.js';
import type { RoleAssignment, RoleWithPermissions } from '../../types/index.js';

/** All known permission codes grouped by category for the role editor. */
const PERMISSION_GROUPS: { label: string; permissions: { value: string; label: string }[] }[] = [
  {
    label: 'Administration',
    permissions: [
      { value: 'admin', label: 'admin (full access)' },
      { value: 'user-management:read', label: 'user-management:read' },
      { value: 'user-management:write', label: 'user-management:write' },
      { value: 'role-management:read', label: 'role-management:read' },
      { value: 'role-management:write', label: 'role-management:write' },
      { value: 'organization:read', label: 'organization:read' },
      { value: 'organization:write', label: 'organization:write' },
    ],
  },
  {
    label: 'Events',
    permissions: [
      { value: 'events:read', label: 'events:read' },
      { value: 'events:write', label: 'events:write' },
    ],
  },
  {
    label: 'Teams',
    permissions: [
      { value: 'team-management:read', label: 'team-management:read' },
      { value: 'team-management:write', label: 'team-management:write' },
    ],
  },
  {
    label: 'Sites and rooms',
    permissions: [
      { value: 'site-management:read', label: 'site-management:read' },
      { value: 'site-management:write', label: 'site-management:write' },
      { value: 'room-management:read', label: 'room-management:read' },
      { value: 'room-management:write', label: 'room-management:write' },
    ],
  },
  {
    label: 'Work roles and certifications',
    permissions: [
      { value: 'work-role-management:read', label: 'work-role-management:read' },
      { value: 'work-role-management:write', label: 'work-role-management:write' },
      { value: 'certification-management:read', label: 'certification-management:read' },
      { value: 'certification-management:write', label: 'certification-management:write' },
    ],
  },
];

const ALL_PERMISSION_OPTIONS = PERMISSION_GROUPS.flatMap(g => g.permissions);

function permissionLabel(code: string): string {
  return ALL_PERMISSION_OPTIONS.find(p => p.value === code)?.label ?? code;
}

interface RoleFormState {
  name: string;
  description: string;
  permissions: string[];
}

function emptyForm(): RoleFormState {
  return { name: '', description: '', permissions: [] };
}

function OrgRolesPage() {
  const { t } = useTranslation();
  const activeOrganizationId = useAppSelector(selectActiveOrganizationId);
  const organizationsLoaded = useAppSelector(selectIsOrganizationLoaded);
  const organizationsError = useAppSelector(selectOrganizationsError);
  const { hasPermission } = usePermissions();
  const canRead = hasPermission('role-management:read');
  const canWrite = hasPermission('role-management:write');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithPermissions | null>(null);
  const [form, setForm] = useState<RoleFormState>(emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedRoleId, setExpandedRoleId] = useState<number | null>(null);
  const [assignUserId, setAssignUserId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  const {
    data: roles,
    isLoading: loading,
    isError,
  } = useGetRolesQuery(activeOrganizationId ?? skipToken);

  const [createRole] = useCreateRoleMutation();
  const [updateRole] = useUpdateRoleMutation();
  const [deleteRole] = useDeleteRoleMutation();
  const [assignRole] = useAssignRoleMutation();
  const [unassignRole] = useUnassignRoleMutation();

  // User list for the assignment dropdown (only fetched when a role is expanded).
  const { data: userList, isError: userListError } = useGetUserListQuery(
    expandedRoleId !== null ? undefined : skipToken,
  );

  const {
    data: assignments,
    isLoading: assignmentsLoading,
    isError: assignmentsError,
  } = useGetRoleAssignmentsQuery(
    activeOrganizationId && expandedRoleId !== null
      ? { organizationId: activeOrganizationId, roleId: expandedRoleId }
      : skipToken,
  );

  const openCreate = () => {
    setEditingRole(null);
    setForm(emptyForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (role: RoleWithPermissions) => {
    setEditingRole(role);
    setForm({ name: role.name, description: role.description, permissions: role.permissions });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!activeOrganizationId || !form.name.trim()) return;
    setFormError(null);
    try {
      if (editingRole) {
        await updateRole({
          organizationId: activeOrganizationId,
          roleId: editingRole.id,
          data: {
            name: form.name.trim(),
            description: form.description.trim(),
            permissions: form.permissions,
          },
        }).unwrap();
      } else {
        await createRole({
          organizationId: activeOrganizationId,
          data: {
            name: form.name.trim(),
            description: form.description.trim(),
            permissions: form.permissions,
          },
        }).unwrap();
      }
      setModalOpen(false);
      setEditingRole(null);
      setForm(emptyForm());
    } catch (err) {
      setFormError(getApiErrorMessage(err));
    }
  };

  const handleDelete = async (role: RoleWithPermissions) => {
    if (!activeOrganizationId) return;
    if (!window.confirm(t('roles.deleteRoleConfirm', { name: role.name }))) return;
    try {
      await deleteRole({ organizationId: activeOrganizationId, roleId: role.id }).unwrap();
      if (expandedRoleId === role.id) setExpandedRoleId(null);
    } catch {
      // Ignore
    }
  };

  const handleAssign = async () => {
    if (!activeOrganizationId || expandedRoleId === null || !assignUserId) return;
    setAssignError(null);
    try {
      await assignRole({
        organizationId: activeOrganizationId,
        roleId: expandedRoleId,
        data: { userId: assignUserId },
      }).unwrap();
      setAssignUserId(null);
    } catch (err) {
      setAssignError(getApiErrorMessage(err));
    }
  };

  const handleUnassign = async (assignment: RoleAssignment) => {
    if (!activeOrganizationId || expandedRoleId === null) return;
    setAssignError(null);
    try {
      await unassignRole({
        organizationId: activeOrganizationId,
        roleId: expandedRoleId,
        assignmentId: assignment.id,
      }).unwrap();
    } catch (err) {
      setAssignError(getApiErrorMessage(err));
    }
  };

  if (!organizationsLoaded || (loading && !roles)) {
    return (
      <Center p="xl">
        <Loader />
      </Center>
    );
  }

  if (!activeOrganizationId) {
    return (
      <Box p="md">
        <Alert color="yellow">{t('noOrganization.message')}</Alert>
      </Box>
    );
  }

  if (!canRead) {
    return (
      <Box p="md">
        <Alert color="red">{t('roles.noAccess')}</Alert>
      </Box>
    );
  }

  const userOptions = (userList ?? []).map(u => ({ value: u.id, label: u.name }));
  const assignedUserIds = new Set((assignments ?? []).map(a => a.userId));
  const availableUserOptions = userOptions.filter(o => !assignedUserIds.has(o.value));

  return (
    <Box p="md">
      <Group justify="space-between" mb="md">
        <Title order={3}>{t('roles.title')}</Title>
        {canWrite && (
          <Button variant="filled" onClick={openCreate}>
            {t('roles.addNew')}
          </Button>
        )}
      </Group>

      {isError || organizationsError ? (
        <QueryError />
      ) : (
        <Stack gap="sm">
          {(roles ?? []).length === 0 ? (
            <Text c="dimmed">{t('roles.noRoles')}</Text>
          ) : (
            (roles ?? []).map(role => (
              <Paper key={role.id} shadow="sm" withBorder p="md">
                <Group justify="space-between" wrap="wrap">
                  <UnstyledButton
                    onClick={() => setExpandedRoleId(expandedRoleId === role.id ? null : role.id)}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <Group gap="sm" wrap="nowrap">
                      <IconChevronDown
                        size={16}
                        style={{
                          flexShrink: 0,
                          transform: expandedRoleId === role.id ? 'rotate(180deg)' : 'none',
                          transition: 'transform 150ms ease',
                        }}
                      />
                      <Text fw={500}>{role.name}</Text>
                    </Group>
                  </UnstyledButton>
                  <Group gap="sm" wrap="wrap">
                    {role.permissions.length > 0 ? (
                      <Group gap={4} wrap="wrap">
                        {role.permissions.map(p => (
                          <Badge
                            key={p}
                            size="sm"
                            variant="light"
                            color={p === 'admin' ? 'red' : 'blue'}
                          >
                            {permissionLabel(p)}
                          </Badge>
                        ))}
                      </Group>
                    ) : (
                      <Text size="sm" c="dimmed">
                        {t('roles.noPermissions')}
                      </Text>
                    )}
                  </Group>
                  {canWrite && (
                    <Group gap="xs">
                      <Button variant="subtle" size="xs" onClick={() => openEdit(role)}>
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="subtle"
                        color="red"
                        size="xs"
                        onClick={() => handleDelete(role)}
                      >
                        {t('common.delete')}
                      </Button>
                    </Group>
                  )}
                </Group>
                {role.description && (
                  <Text size="sm" c="dimmed" mt={4}>
                    {role.description}
                  </Text>
                )}

                <Collapse expanded={expandedRoleId === role.id}>
                  <Box
                    mt="md"
                    pt="sm"
                    style={{ borderTop: '1px solid var(--mantine-color-gray-3)' }}
                  >
                    <Text size="sm" fw={500} mb="xs">
                      {t('roles.assignments')}
                    </Text>
                    {assignmentsError ? (
                      <QueryError />
                    ) : assignmentsLoading ? (
                      <Loader size="sm" />
                    ) : (
                      <Stack gap="xs">
                        {(assignments ?? []).length === 0 ? (
                          <Text size="sm" c="dimmed">
                            {t('roles.noAssignments')}
                          </Text>
                        ) : (
                          <Table striped>
                            <Table.Thead>
                              <Table.Tr>
                                <Table.Th>{t('common.name')}</Table.Th>
                                <Table.Th>{t('common.email')}</Table.Th>
                                {canWrite && <Table.Th>{t('common.actions')}</Table.Th>}
                              </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                              {(assignments ?? []).map(a => (
                                <Table.Tr key={a.id}>
                                  <Table.Td>{a.userName}</Table.Td>
                                  <Table.Td>{a.userEmail}</Table.Td>
                                  {canWrite && (
                                    <Table.Td>
                                      <Button
                                        variant="subtle"
                                        color="red"
                                        size="xs"
                                        onClick={() => handleUnassign(a)}
                                      >
                                        {t('roles.remove')}
                                      </Button>
                                    </Table.Td>
                                  )}
                                </Table.Tr>
                              ))}
                            </Table.Tbody>
                          </Table>
                        )}

                        {canWrite && (
                          <>
                            {userListError ? (
                              <QueryError />
                            ) : (
                              <Group align="flex-end" mt="sm">
                                <Select
                                  data={availableUserOptions}
                                  value={assignUserId}
                                  onChange={setAssignUserId}
                                  placeholder={t('roles.selectUser')}
                                  searchable
                                  clearable
                                  style={{ flex: 1 }}
                                />
                                <Button onClick={handleAssign} disabled={!assignUserId}>
                                  {t('roles.assign')}
                                </Button>
                              </Group>
                            )}
                            {assignError && (
                              <Alert color="red" variant="light">
                                {assignError}
                              </Alert>
                            )}
                          </>
                        )}
                      </Stack>
                    )}
                  </Box>
                </Collapse>
              </Paper>
            ))
          )}
        </Stack>
      )}

      <Modal
        opened={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRole ? t('roles.editRole') : t('roles.newRole')}
        size="lg"
      >
        {formError && (
          <Alert color="red" variant="light" mb="md">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('common.name')}
          value={form.name}
          onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
          required
          mb="sm"
        />
        <Textarea
          label={t('common.description')}
          value={form.description}
          onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
          mb="sm"
          minRows={2}
        />
        <MultiSelect
          label={t('roles.permissions')}
          placeholder={t('roles.selectPermissions')}
          value={form.permissions}
          onChange={value => setForm(f => ({ ...f, permissions: value }))}
          data={PERMISSION_GROUPS.map(g => ({ group: g.label, items: g.permissions }))}
          searchable
          mb="md"
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setModalOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="filled" onClick={handleSave} disabled={!form.name.trim()}>
            {t('common.save')}
          </Button>
        </Group>
      </Modal>
    </Box>
  );
}

export default OrgRolesPage;
