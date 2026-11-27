import React, { useState } from 'react';
import {
  ArrowRightLeft,
  MoreHorizontal,
  Pencil,
  Power,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users as UsersIcon,
} from 'lucide-react';
import { PageHeader } from '../../../components/PageHeader';
import { UsersPageSkeleton } from '../../../pages/UsersPageSkeleton';
import {
  Alert,
  AnimatedCounter,
  Badge,
  Button,
  Card,
  Dropdown,
  Input,
  Select,
  StaggerGroup,
  StaggerItem,
  type DropdownItem,
} from '../../../design-system';
import { useTranslation } from '../../../i18n';
import { useAuth } from '../../auth/useAuth';
import type { RoleCode } from '../types';
import {
  EditMemberRoleModal,
  InviteMemberModal,
  PromoteAdminConfirmModal,
  RemoveMemberModal,
  ToggleStatusConfirmModal,
} from './MemberModals';
import { useCompanyMembers, type MemberDraft, type RemoteMember } from './useCompanyMembers';

const ROLES: RoleCode[] = ['ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'VIEWER'];
const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getRoleBadgeVariant(role: RoleCode): 'primary' | 'warning' | 'info' | 'neutral' {
  switch (role) {
    case 'ADMIN':
      return 'primary';
    case 'WAREHOUSE_MANAGER':
      return 'warning';
    case 'WAREHOUSE_STAFF':
      return 'info';
    case 'VIEWER':
    default:
      return 'neutral';
  }
}

function getInitials(name?: string, email?: string) {
  if (name?.trim()) {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (email?.slice(0, 2) || 'MB').toUpperCase();
}

export const SupabaseUsersView: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const roleOptions = ROLES.map((role) => ({ value: role, label: t(`topbar.roleShort.${role}`) }));

  const {
    warehouses,
    loading,
    error,
    setError,
    notice,
    setNotice,
    search,
    setSearch,
    roleFilter,
    setRoleFilter,
    statusFilter,
    setStatusFilter,
    hasActiveFilters,
    resetFilters,
    stats,
    filteredMembers,
    load,
    invokeAdminUsers,
  } = useCompanyMembers();

  // Invite modal state (errors & success feedback stay scoped inside the popup)
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleCode>('WAREHOUSE_STAFF');
  const [inviteWarehouseIds, setInviteWarehouseIds] = useState<string[]>([]);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccessKey, setInviteSuccessKey] = useState<string | null>(null);
  const [isInviting, setIsInviting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Edit Role & Warehouse modal
  const [editingMember, setEditingMember] = useState<RemoteMember | null>(null);
  const [editDraft, setEditDraft] = useState<MemberDraft>({
    roleCode: 'WAREHOUSE_STAFF',
    warehouseIds: [],
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingRole, setIsSavingRole] = useState(false);

  // Admin promotion confirmation
  const [pendingRoleConfirm, setPendingRoleConfirm] = useState<{
    member: RemoteMember;
    draft: MemberDraft;
  } | null>(null);
  const [promoteError, setPromoteError] = useState<string | null>(null);

  // Deactivate / Activate status confirm modal
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<RemoteMember | null>(null);
  const [reactivateWarehouseIds, setReactivateWarehouseIds] = useState<string[]>([]);
  const [reactivateError, setReactivateError] = useState<string | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Permanent removal confirm modal
  const [removal, setRemoval] = useState<{ member: RemoteMember; requestId: string } | null>(null);
  const [removalEmail, setRemovalEmail] = useState('');
  const [removalError, setRemovalError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const resetInviteForm = () => {
    setInviteEmail('');
    setInviteRole('WAREHOUSE_STAFF');
    setInviteWarehouseIds([]);
    setInviteLink(null);
    setInviteError(null);
    setInviteSuccessKey(null);
    setCopiedLink(false);
  };

  const handleOpenInvite = () => {
    resetInviteForm();
    setInviteModalOpen(true);
  };

  const handleInviteEmailChange = (value: string) => {
    setInviteEmail(value);
    if (inviteError) setInviteError(null);
  };

  const handleInviteRoleChange = (role: RoleCode) => {
    setInviteRole(role);
    if (inviteError) setInviteError(null);
  };

  const toggleInviteWarehouse = (warehouseId: string) => {
    setInviteWarehouseIds((current) =>
      current.includes(warehouseId)
        ? current.filter((id) => id !== warehouseId)
        : [...current, warehouseId]
    );
    if (inviteError) setInviteError(null);
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);

    const trimmedEmail = inviteEmail.trim();
    if (!BASIC_EMAIL_REGEX.test(trimmedEmail)) {
      setInviteError('members.invalidEmail');
      return;
    }

    if (inviteRole !== 'ADMIN' && inviteWarehouseIds.length === 0) {
      setInviteError('members.warehouseRequired');
      return;
    }

    setIsInviting(true);
    const result = await invokeAdminUsers(
      {
        action: 'invite',
        email: trimmedEmail,
        roleCode: inviteRole,
        warehouseIds: inviteRole === 'ADMIN' ? [] : inviteWarehouseIds,
      },
      { suppressPageError: true }
    );
    setIsInviting(false);

    if (!result.ok) {
      setInviteError(result.errorKey);
      return;
    }

    const successKey = result.data.emailSent ? 'members.sent' : 'members.created';
    if (typeof result.data.invitationUrl === 'string') {
      setInviteLink(result.data.invitationUrl);
      setInviteSuccessKey(successKey);
      void load({ silent: true });
    } else {
      setInviteModalOpen(false);
      setNotice({ key: successKey });
      void load();
    }
  };

  const copyInviteLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Clipboard unavailable in insecure context
    }
  };

  const handleOpenEditRole = (member: RemoteMember) => {
    setEditingMember(member);
    setEditDraft({
      roleCode: member.role_code,
      warehouseIds: [...member.warehouse_ids],
    });
    setEditError(null);
    setPromoteError(null);
  };

  const toggleEditWarehouse = (warehouseId: string) => {
    setEditDraft((prev) => ({
      ...prev,
      warehouseIds: prev.warehouseIds.includes(warehouseId)
        ? prev.warehouseIds.filter((id) => id !== warehouseId)
        : [...prev.warehouseIds, warehouseId],
    }));
    setEditError(null);
  };

  const executeSaveRole = async (member: RemoteMember, draft: MemberDraft) => {
    setIsSavingRole(true);
    setEditError(null);
    setPromoteError(null);
    const result = await invokeAdminUsers(
      {
        action: 'update',
        userId: member.user_id,
        roleCode: draft.roleCode,
        status: member.membership_status,
        warehouseIds: draft.roleCode === 'ADMIN' ? [] : draft.warehouseIds,
      },
      { suppressPageError: true }
    );
    setIsSavingRole(false);
    if (!result.ok) {
      if (pendingRoleConfirm) {
        setPromoteError(result.errorKey);
      } else {
        setEditError(result.errorKey);
      }
      return;
    }
    setNotice({ key: 'members.updated' });
    setEditingMember(null);
    setPendingRoleConfirm(null);
    await load();
  };

  const handleRequestSaveRole = () => {
    if (!editingMember) return;
    if (editDraft.roleCode !== 'ADMIN' && editDraft.warehouseIds.length === 0) {
      setEditError('members.warehouseRequired');
      return;
    }
    if (editDraft.roleCode === 'ADMIN' && editingMember.role_code !== 'ADMIN') {
      setPromoteError(null);
      setPendingRoleConfirm({ member: editingMember, draft: editDraft });
      return;
    }
    void executeSaveRole(editingMember, editDraft);
  };

  const handleOpenStatusConfirm = (member: RemoteMember) => {
    setStatusConfirmTarget(member);
    setReactivateError(null);
    if (member.membership_status === 'inactive' && member.role_code !== 'ADMIN') {
      setReactivateWarehouseIds(
        member.warehouse_ids.filter((id) => warehouses.some((warehouse) => warehouse.id === id))
      );
    } else {
      setReactivateWarehouseIds([...member.warehouse_ids]);
    }
  };

  const toggleReactivateWarehouse = (warehouseId: string) => {
    setReactivateWarehouseIds((current) =>
      current.includes(warehouseId)
        ? current.filter((id) => id !== warehouseId)
        : [...current, warehouseId]
    );
    setReactivateError(null);
  };

  const handleToggleStatus = async () => {
    if (!statusConfirmTarget) return;
    const nextStatus = statusConfirmTarget.membership_status === 'active' ? 'inactive' : 'active';
    const warehouseIds =
      statusConfirmTarget.role_code === 'ADMIN'
        ? []
        : nextStatus === 'active'
        ? statusConfirmTarget.warehouse_ids.length > 0
          ? statusConfirmTarget.warehouse_ids
          : reactivateWarehouseIds
        : statusConfirmTarget.warehouse_ids;

    if (
      nextStatus === 'active' &&
      statusConfirmTarget.role_code !== 'ADMIN' &&
      warehouseIds.length === 0
    ) {
      setReactivateError('members.warehouseRequired');
      return;
    }

    setIsUpdatingStatus(true);
    setReactivateError(null);
    const result = await invokeAdminUsers(
      {
        action: 'update',
        userId: statusConfirmTarget.user_id,
        roleCode: statusConfirmTarget.role_code,
        status: nextStatus,
        warehouseIds,
      },
      { suppressPageError: true }
    );
    setIsUpdatingStatus(false);
    if (!result.ok) {
      setReactivateError(result.errorKey);
      return;
    }
    setNotice({ key: 'members.updated' });
    setStatusConfirmTarget(null);
    await load();
  };

  const handleTransferOwner = async (member: RemoteMember) => {
    const result = await invokeAdminUsers({ action: 'transfer-owner', userId: member.user_id });
    if (result.ok) {
      setNotice({ key: 'members.transferred', name: member.full_name || member.email });
      await load();
    }
  };

  const handleOpenRemoval = (member: RemoteMember) => {
    setRemovalEmail('');
    setRemovalError(null);
    setRemoval({ member, requestId: crypto.randomUUID() });
  };

  const handleConfirmRemoval = async () => {
    if (!removal) return;
    setRemoving(true);
    setRemovalError(null);
    try {
      const result = await invokeAdminUsers(
        {
          action: 'remove-member',
          userId: removal.member.user_id,
          membershipId: removal.member.membership_id,
          requestId: removal.requestId,
        },
        { suppressPageError: true }
      );
      if (!result.ok) {
        setRemovalError(result.errorKey);
        return;
      }
      if (result.data.ok) {
        setRemoval(null);
        await load();
        setNotice({ key: 'companyOperations.removed' });
      }
    } finally {
      setRemoving(false);
    }
  };

  const buildRowOverflowItems = (member: RemoteMember): DropdownItem[] => {
    const isOwner = member.is_owner;
    const isActive = member.membership_status === 'active';
    const isProtectedPeerAdmin =
      !user?.isOwner && member.role_code === 'ADMIN' && member.user_id !== user?.id;
    const canTransferOwner =
      Boolean(user?.isOwner) && !isOwner && member.role_code === 'ADMIN' && isActive;
    const canRemove =
      Boolean(member.membership_id) &&
      member.user_id !== user?.id &&
      !isOwner &&
      user?.role === 'ADMIN' &&
      (member.role_code !== 'ADMIN' || Boolean(user.isOwner));

    const items: DropdownItem[] = [
      {
        id: `toggle-status-${member.user_id}`,
        label: isActive ? t('members.disable') : t('members.enable'),
        icon: <Power className="w-3.5 h-3.5" />,
        disabled: isOwner || isProtectedPeerAdmin,
        onClick: () => handleOpenStatusConfirm(member),
      },
    ];

    if (canTransferOwner) {
      items.push({
        id: `transfer-owner-${member.user_id}`,
        label: t('members.transfer'),
        icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
        onClick: () => void handleTransferOwner(member),
      });
    }

    if (canRemove) {
      items.push({ divider: true });
      items.push({
        id: `remove-member-${member.user_id}`,
        label: t('companyOperations.remove'),
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        onClick: () => handleOpenRemoval(member),
      });
    }

    return items;
  };

  if (loading) {
    return <UsersPageSkeleton />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('members.title')}
        description={t('members.description', {
          company: user?.company?.name ?? t('members.company'),
        })}
        actions={
          <Button
            id="btn-create-invite"
            variant="primary"
            size="sm"
            iconLeft={<UserPlus className="w-4 h-4" />}
            onClick={handleOpenInvite}
          >
            {t('members.createInvite')}
          </Button>
        }
      />

      {error && (
        <Alert variant="error" message={t(error)} dismissible onDismiss={() => setError(null)} />
      )}
      {notice && (
        <Alert
          variant="success"
          message={t(notice.key, notice.name ? { name: notice.name } : undefined)}
          dismissible
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* KPI Metric Strip */}
      <StaggerGroup
        preset="cards"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <StaggerItem index={0}>
          <Card padding="sm" className="h-full">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">{t('members.kpiTotal')}</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  <AnimatedCounter value={stats.total} />
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-blue-50 text-blue-600">
                <UsersIcon className="w-5 h-5" />
              </div>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem index={1}>
          <Card padding="sm" className="h-full">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">{t('members.kpiActive')}</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600 mt-1">
                  <AnimatedCounter value={stats.active} />
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600">
                <UserCheck className="w-5 h-5" />
              </div>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem index={2}>
          <Card padding="sm" className="h-full">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">{t('members.kpiInactive')}</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-600 mt-1">
                  <AnimatedCounter value={stats.inactive} />
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-100 text-slate-600">
                <UserX className="w-5 h-5" />
              </div>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem index={3}>
          <Card padding="sm" className="h-full">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">{t('members.kpiAdmins')}</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-1">
                  <AnimatedCounter value={stats.admins} />
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-blue-50 text-blue-600">
                <ShieldCheck className="w-5 h-5" />
              </div>
            </div>
          </Card>
        </StaggerItem>
      </StaggerGroup>

      {/* Filter and Members Table */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="flex-1 md:max-w-md">
            <Input
              placeholder={t('members.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              prefix={<Search className="w-4 h-4 text-slate-400" />}
            />
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
            <div className="w-full sm:w-44">
              <Select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: t('members.filterRoleAll') },
                  ...roleOptions,
                ]}
              />
            </div>

            <div className="w-full sm:w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: t('members.filterStatusAll') },
                  { value: 'active', label: t('members.statusActive') },
                  { value: 'inactive', label: t('members.statusInactive') },
                ]}
              />
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="md"
                iconLeft={<RotateCcw className="w-3.5 h-3.5" />}
                onClick={resetFilters}
              >
                {t('members.resetFilters')}
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-3 px-4">{t('members.member')}</th>
                <th className="py-3 px-4">{t('members.role')}</th>
                <th className="py-3 px-4">{t('members.warehouse')}</th>
                <th className="py-3 px-4">{t('members.status')}</th>
                <th className="py-3 px-4 text-right">{t('members.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-500">
                    <p className="font-medium">{t('members.noMembersFound')}</p>
                    {hasActiveFilters && (
                      <Button variant="ghost" size="sm" className="mt-2" onClick={resetFilters}>
                        {t('members.resetFilters')}
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredMembers.map((member) => {
                  const isOwner = member.is_owner;
                  const isActive = member.membership_status === 'active';
                  const isProtectedPeerAdmin =
                    !user?.isOwner && member.role_code === 'ADMIN' && member.user_id !== user?.id;
                  const cannotEditMember = (isOwner && !user?.isOwner) || isProtectedPeerAdmin;
                  const overflowItems = buildRowOverflowItems(member);
                  const hasAnyActionableOverflow = overflowItems.some(
                    (item) => !item.divider && !item.disabled
                  );
                  const visibleWarehouseCodes = member.warehouse_codes?.slice(0, 2) ?? [];
                  const hiddenWarehouseCount = Math.max(
                    0,
                    (member.warehouse_codes?.length ?? 0) - visibleWarehouseCodes.length
                  );

                  return (
                    <tr key={member.user_id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-slate-700 text-xs font-mono shrink-0">
                            {getInitials(member.full_name, member.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-semibold text-slate-900 truncate max-w-[220px]">
                                {member.full_name || t('members.unnamed')}
                              </p>
                              {isOwner && (
                                <Badge variant="primary" size="sm" className="text-[10px] px-1.5 py-0">
                                  {t('members.owner')}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 truncate max-w-[220px] font-mono mt-0.5">
                              {member.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={getRoleBadgeVariant(member.role_code)} size="sm">
                          {t(`topbar.roleShort.${member.role_code}`)}
                        </Badge>
                      </td>

                      <td className="py-3 px-4 min-w-40">
                        {member.role_code === 'ADMIN' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-800 border border-blue-100">
                            {t('members.allWarehouses')}
                          </span>
                        ) : visibleWarehouseCodes.length > 0 ? (
                          <div
                            className="flex flex-wrap items-center gap-1"
                            title={member.warehouse_codes.join(', ')}
                          >
                            {visibleWarehouseCodes.map((code) => (
                              <span
                                key={code}
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] font-semibold text-slate-700"
                              >
                                {code}
                              </span>
                            ))}
                            {hiddenWarehouseCount > 0 && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] font-medium text-slate-600">
                                +{hiddenWarehouseCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 italic">
                            {t('members.warehouseRequired')}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={isActive ? 'success' : 'neutral'} size="sm" dot>
                          {isActive ? t('members.statusActive') : t('members.statusInactive')}
                        </Badge>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            id={`btn-edit-role-${member.user_id}`}
                            variant="secondary"
                            size="sm"
                            iconLeft={<Pencil className="w-3.5 h-3.5" />}
                            disabled={cannotEditMember}
                            onClick={() => handleOpenEditRole(member)}
                          >
                            {t('members.editRole')}
                          </Button>

                          <Dropdown
                            portal
                            align="right"
                            width="w-60"
                            disabled={!hasAnyActionableOverflow}
                            items={overflowItems}
                            trigger={
                              <button
                                id={`btn-member-actions-${member.user_id}`}
                                type="button"
                                disabled={!hasAnyActionableOverflow}
                                aria-label={t('members.moreActionsFor', { email: member.email })}
                                className={`inline-flex items-center justify-center min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 rounded-md border transition-colors duration-150 ${
                                  hasAnyActionableOverflow
                                    ? 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 hover:border-slate-300 cursor-pointer'
                                    : 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
                                }`}
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {removal && (
        <RemoveMemberModal
          member={removal.member}
          companyName={user?.company?.name ?? ''}
          confirmEmail={removalEmail}
          onConfirmEmailChange={(val) => {
            setRemovalEmail(val);
            if (removalError) setRemovalError(null);
          }}
          error={removalError}
          removing={removing}
          onClose={() => setRemoval(null)}
          onConfirm={() => void handleConfirmRemoval()}
        />
      )}

      {inviteModalOpen && (
        <InviteMemberModal
          open
          onClose={() => setInviteModalOpen(false)}
          inviteEmail={inviteEmail}
          onInviteEmailChange={handleInviteEmailChange}
          inviteRole={inviteRole}
          onInviteRoleChange={handleInviteRoleChange}
          inviteWarehouseIds={inviteWarehouseIds}
          onToggleWarehouse={toggleInviteWarehouse}
          inviteLink={inviteLink}
          inviteError={inviteError}
          inviteSuccessKey={inviteSuccessKey}
          onResetForAnother={resetInviteForm}
          copiedLink={copiedLink}
          onCopyLink={() => void copyInviteLink()}
          isInviting={isInviting}
          onSubmit={handleSendInvite}
          warehouses={warehouses}
          roleOptions={roleOptions}
        />
      )}

      {editingMember && !pendingRoleConfirm && (
        <EditMemberRoleModal
          member={editingMember}
          draft={editDraft}
          onDraftChange={setEditDraft}
          onToggleWarehouse={toggleEditWarehouse}
          editError={editError}
          onClearEditError={() => setEditError(null)}
          isSaving={isSavingRole}
          onClose={() => setEditingMember(null)}
          onSave={handleRequestSaveRole}
          warehouses={warehouses}
          roleOptions={roleOptions}
          getInitials={getInitials}
        />
      )}

      {pendingRoleConfirm && (
        <PromoteAdminConfirmModal
          member={pendingRoleConfirm.member}
          draft={pendingRoleConfirm.draft}
          error={promoteError}
          isSaving={isSavingRole}
          onClose={() => setPendingRoleConfirm(null)}
          onConfirm={() =>
            void executeSaveRole(pendingRoleConfirm.member, pendingRoleConfirm.draft)
          }
        />
      )}

      {statusConfirmTarget && (
        <ToggleStatusConfirmModal
          member={statusConfirmTarget}
          warehouses={warehouses}
          reactivateWarehouseIds={reactivateWarehouseIds}
          onToggleReactivateWarehouse={toggleReactivateWarehouse}
          reactivateError={reactivateError}
          isUpdating={isUpdatingStatus}
          onClose={() => setStatusConfirmTarget(null)}
          onConfirm={() => void handleToggleStatus()}
        />
      )}
    </div>
  );
};
