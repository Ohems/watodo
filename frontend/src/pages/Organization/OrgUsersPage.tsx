import { Badge } from '@mantine/core';
import { skipToken } from '@reduxjs/toolkit/query/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useGetOrganizationUsersQuery } from '../../api/index.js';
import { UserAvatar } from '../../components/Attachments/index.js';
import DataTable, { type DataTableColumn } from '../../components/DataTable/DataTable.js';
import { useAppSelector } from '../../hooks/redux.js';
import {
  selectActiveOrganizationId,
  selectIsOrganizationLoaded,
  selectOrganizationsError,
} from '../../store/organization-slice.js';
import type { OrganizationUserListItem } from '../../types/index.js';

function OrgUsersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const activeOrganizationId = useAppSelector(selectActiveOrganizationId);
  const organizationsLoaded = useAppSelector(selectIsOrganizationLoaded);
  const organizationsError = useAppSelector(selectOrganizationsError);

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
  );
}

export default OrgUsersPage;
