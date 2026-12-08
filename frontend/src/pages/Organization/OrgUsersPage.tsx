import {
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { skipToken } from '@reduxjs/toolkit/query/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  getApiErrorMessage,
  useAddOrganizationMemberMutation,
  useGetOrganizationUsersQuery,
  useGetPendingUsersQuery,
} from '../../api/index.js';
import { UserAvatar } from '../../components/Attachments/index.js';
import DataTable, { type DataTableColumn } from '../../components/DataTable/DataTable.js';
import { QueryError } from '../../components/QueryState/index.js';
import { useAppSelector } from '../../hooks/redux.js';
import { usePermissions } from '../../hooks/use-permissions.js';
import {
  selectActiveOrganizationId,
  selectIsOrganizationLoaded,
  selectOrganizationsError,
} from '../../store/organization-slice.js';
import type { OrganizationUserListItem } from '../../types/index.js';

function PendingUsersSection({ organizationId }: { organizationId: string }) {
  const { t } = useTranslation();
  const { data: pending, isLoading, isError } = useGetPendingUsersQuery();
  const [addMember] = useAddOrganizationMemberMutation();
  const [error, setError] = useState<string | null>(null);

  const handleApprove = async (userId: string) => {
    setError(null);
    try {
      await addMember({ organizationId, userId }).unwrap();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  if (isLoading) {
    return (
      <Box ta="center" py="sm">
        <Loader size="sm" />
      </Box>
    );
  }
  if (isError) return <QueryError />;
  if (!pending || pending.length === 0) return null;

  return (
    <Paper shadow="sm" withBorder p="md" mb="md">
      <Title order={4} mb="sm">
        {t('orgUsers.pendingUsers')}
      </Title>
      <Text size="sm" c="dimmed" mb="sm">
        {t('orgUsers.pendingUsersHint')}
      </Text>
      {error && (
        <Alert color="red" variant="light" mb="sm">
          {error}
        </Alert>
      )}
      <Table striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('common.name')}</Table.Th>
            <Table.Th>{t('common.email')}</Table.Th>
            <Table.Th>{t('orgUsers.joinedAt')}</Table.Th>
            <Table.Th>{t('common.actions')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {pending.map(user => (
            <Table.Tr key={user.id}>
              <Table.Td>
                <Group gap="xs">
                  <UserAvatar userId={user.id} name={user.name} size="sm" color="blue" />
                  <Text fw={500}>{user.name}</Text>
                </Group>
              </Table.Td>
              <Table.Td>{user.email}</Table.Td>
              <Table.Td>{new Date(user.createdAt).toLocaleDateString()}</Table.Td>
              <Table.Td>
                <Button size="xs" variant="light" onClick={() => handleApprove(user.id)}>
                  {t('orgUsers.approve')}
                </Button>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}

function OrgUsersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const activeOrganizationId = useAppSelector(selectActiveOrganizationId);
  const organizationsLoaded = useAppSelector(selectIsOrganizationLoaded);
  const organizationsError = useAppSelector(selectOrganizationsError);
  const { hasPermission } = usePermissions();
  const canManageUsers = hasPermission('user-management:read');

  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(50);
  const [search, setSearch] = useState('');

  const {
    data,
    isLoading: loading,
    isError,
  } = useGetOrganizationUsersQuery(
    activeOrganizationId
      ? {
          organizationId: activeOrganizationId,
          query: { page, limit, search: search || undefined },
        }
      : skipToken,
  );
  const users = data?.items ?? [];
  const total = data?.total ?? 0;

  const columns: DataTableColumn<OrganizationUserListItem>[] = [
    {
      key: 'avatar',
      label: t('orgUsers.profilePicture'),
      render: item => <UserAvatar userId={item.id} name={item.name} size="sm" color="blue" />,
    },
    {
      key: 'name',
      label: t('common.name'),
      render: item => <span style={{ fontWeight: 500 }}>{item.name}</span>,
    },
    {
      key: 'workRoles',
      label: t('orgUsers.workRoles'),
      render: item =>
        item.workRoles.length > 0 ? (
          <span>
            {item.workRoles.map(role => (
              <Badge
                key={role.id}
                size="sm"
                variant="light"
                color={role.isQualified ? 'green' : 'gray'}
                mr={4}
              >
                {role.name}
              </Badge>
            ))}
          </span>
        ) : (
          <span style={{ color: 'var(--mantine-color-gray-5)' }}>-</span>
        ),
    },
    {
      key: 'teams',
      label: t('teams.title'),
      render: item =>
        item.teams.length > 0 ? (
          <span>
            {item.teams.map(team => (
              <Badge key={team.id} size="sm" variant="light" mr={4}>
                {team.name}
                {team.isManager && ` (${t('teams.manager')})`}
              </Badge>
            ))}
          </span>
        ) : (
          <span style={{ color: 'var(--mantine-color-gray-5)' }}>-</span>
        ),
    },
  ];

  return (
    <Box>
      {activeOrganizationId && canManageUsers && (
        <Box p="md" pb={0}>
          <Stack gap={0}>
            <PendingUsersSection organizationId={activeOrganizationId} />
          </Stack>
        </Box>
      )}
      <DataTable
        title={t('nav.orgUsers')}
        columns={columns}
        data={users}
        total={total}
        page={page}
        limit={limit}
        loading={loading || (!activeOrganizationId && !organizationsLoaded)}
        error={isError || organizationsError}
        onPageChange={setPage}
        onLimitChange={setLimit}
        onSearch={setSearch}
        onRowClick={item => navigate(`/organization/users/${item.id}`)}
      />
    </Box>
  );
}

export default OrgUsersPage;
