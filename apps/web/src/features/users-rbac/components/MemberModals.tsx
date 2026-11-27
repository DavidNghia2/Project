import React from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Mail, UserPlus, Warehouse } from 'lucide-react';
import { Alert, Badge, Button, Input, Modal, Select } from '../../../design-system';
import { useTranslation } from '../../../i18n';
import type { RoleCode } from '../types';
import type { MemberDraft, RemoteMember, RemoteWarehouse } from './useCompanyMembers';

interface RoleOption {
  value: RoleCode;
  label: string;
}

const NoWarehouseNotice: React.FC<{ onNavigate?: () => void }> = ({ onNavigate }) => {
  const { t } = useTranslation();
  return (
    <Alert
      variant="warning"
      message={t('members.noWarehousesWarning')}
      action={
        <Link to="/warehouses" onClick={onNavigate}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            iconLeft={<Warehouse className="w-3.5 h-3.5" />}
          >
            {t('members.goToWarehouses')}
          </Button>
        </Link>
      }
    />
  );
};

export interface InviteMemberModalProps {
  open: boolean;
  onClose: () => void;
  inviteEmail: string;
  onInviteEmailChange: (value: string) => void;
  inviteRole: RoleCode;
  onInviteRoleChange: (role: RoleCode) => void;
  inviteWarehouseIds: string[];
  onToggleWarehouse: (warehouseId: string) => void;
  inviteLink: string | null;
  inviteError?: string | null;
  inviteSuccessKey?: string | null;
  onResetForAnother?: () => void;
  copiedLink: boolean;
  onCopyLink: () => void;
  isInviting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  warehouses: RemoteWarehouse[];
  roleOptions: RoleOption[];
}

export const InviteMemberModal: React.FC<InviteMemberModalProps> = ({
  open,
  onClose,
  inviteEmail,
  onInviteEmailChange,
  inviteRole,
  onInviteRoleChange,
  inviteWarehouseIds,
  onToggleWarehouse,
  inviteLink,
  inviteError = null,
  inviteSuccessKey = null,
  onResetForAnother,
  copiedLink,
  onCopyLink,
  isInviting,
  onSubmit,
  warehouses,
  roleOptions,
}) => {
  const { t } = useTranslation();
  const missingWarehousesForRole = inviteRole !== 'ADMIN' && warehouses.length === 0;
  const selectedWarehouses = warehouses.filter((w) => inviteWarehouseIds.includes(w.id));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('members.invite')}
      description={inviteLink ? t('members.invitedSummary', { email: inviteEmail.trim() }) : t('members.inviteHelp')}
      actions={
        inviteLink ? (
          <>
            {onResetForAnother && (
              <Button
                type="button"
                variant="secondary"
                iconLeft={<UserPlus className="w-3.5 h-3.5" />}
                onClick={onResetForAnother}
              >
                {t('members.inviteAnother')}
              </Button>
            )}
            <Button type="button" variant="primary" onClick={onClose}>
              {t('members.done')}
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onClose} disabled={isInviting}>
              {t('common.cancel')}
            </Button>
            <Button
              form="invite-member-form"
              type="submit"
              loading={isInviting}
              disabled={missingWarehousesForRole}
            >
              {t('members.createInvite')}
            </Button>
          </>
        )
      }
    >
      {inviteLink ? (
        <div className="space-y-4">
          <Alert
            variant="success"
            message={t(inviteSuccessKey ?? 'members.created')}
          />

          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono font-medium text-slate-800 break-all">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {inviteEmail.trim()}
              </span>
              <Badge variant={inviteRole === 'ADMIN' ? 'primary' : 'info'} size="sm">
                {t(`topbar.roleShort.${inviteRole}`)}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/80">
              <span className="text-slate-500">{t('members.scope')}:</span>
              {inviteRole === 'ADMIN' ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-100 font-medium">
                  {t('members.allWarehouses')}
                </span>
              ) : (
                selectedWarehouses.map((wh) => (
                  <span
                    key={wh.id}
                    className="inline-flex items-center px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono font-semibold text-slate-700"
                  >
                    {wh.code}
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="rounded-lg bg-blue-50/80 border border-blue-200 p-3.5 space-y-2">
            <p className="text-xs font-semibold text-blue-950">{t('members.inviteLink')}</p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                readOnly
                aria-label={t('members.inviteLink')}
                value={inviteLink}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 bg-white border border-slate-300 rounded-md px-2.5 py-2 text-xs text-slate-700 font-mono select-all focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Button
                type="button"
                variant={copiedLink ? 'secondary' : 'primary'}
                size="sm"
                onClick={onCopyLink}
                className={copiedLink ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : ''}
                iconLeft={
                  copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )
                }
              >
                {copiedLink ? t('members.copiedLink') : t('members.copyLink')}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <form id="invite-member-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {inviteError && <Alert variant="error" message={t(inviteError)} />}

          <Input
            label={t('auth.email')}
            type="email"
            value={inviteEmail}
            onChange={(e) => onInviteEmailChange(e.target.value)}
            required
            disabled={isInviting}
            placeholder="member@example.com"
          />

          <Select
            label={t('members.role')}
            value={inviteRole}
            disabled={isInviting}
            onChange={(e) => onInviteRoleChange(e.target.value as RoleCode)}
            options={roleOptions}
          />

          {inviteRole !== 'ADMIN' && (
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  {t('members.scope')} <span className="text-rose-500">*</span>
                </label>
                {warehouses.length > 0 && (
                  <span className="text-xs text-slate-500">
                    {t('members.selectedWarehousesCount', { count: inviteWarehouseIds.length })}
                  </span>
                )}
              </div>

              {warehouses.length === 0 ? (
                <NoWarehouseNotice onNavigate={onClose} />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                  {warehouses.map((warehouse) => (
                    <label
                      key={warehouse.id}
                      className="flex items-center gap-2 p-2.5 sm:p-2 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={inviteWarehouseIds.includes(warehouse.id)}
                        disabled={isInviting}
                        onChange={() => onToggleWarehouse(warehouse.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="font-mono font-semibold">{warehouse.code}</span>
                      <span className="text-slate-500 truncate">
                        {[warehouse.name, warehouse.country_code].filter(Boolean).join(' · ')}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>
      )}
    </Modal>
  );
};

export interface EditMemberRoleModalProps {
  member: RemoteMember;
  draft: MemberDraft;
  onDraftChange: (updater: (prev: MemberDraft) => MemberDraft) => void;
  onToggleWarehouse: (warehouseId: string) => void;
  editError: string | null;
  onClearEditError: () => void;
  isSaving: boolean;
  onClose: () => void;
  onSave: () => void;
  warehouses: RemoteWarehouse[];
  roleOptions: RoleOption[];
  getInitials: (name?: string, email?: string) => string;
}

export const EditMemberRoleModal: React.FC<EditMemberRoleModalProps> = ({
  member,
  draft,
  onDraftChange,
  onToggleWarehouse,
  editError,
  onClearEditError,
  isSaving,
  onClose,
  onSave,
  warehouses,
  roleOptions,
  getInitials,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      open
      onClose={onClose}
      title={t('members.editRoleModalTitle')}
      description={t('members.editRoleModalDesc')}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={isSaving} onClick={onSave}>
            {t('members.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50">
          <div className="w-10 h-10 rounded-full bg-blue-100 border border-blue-200 text-blue-800 font-bold flex items-center justify-center font-mono shrink-0">
            {getInitials(member.full_name, member.email)}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-900 truncate">
              {member.full_name || member.email}
            </p>
            <p className="text-xs text-slate-500 font-mono truncate">{member.email}</p>
          </div>
        </div>

        <Select
          id={`member-role-${member.user_id}`}
          label={t('members.role')}
          aria-label={t('members.memberRole', { email: member.email })}
          value={draft.roleCode}
          disabled={member.is_owner || isSaving}
          onChange={(e) => {
            const nextRole = e.target.value as RoleCode;
            onDraftChange((prev) => ({
              ...prev,
              roleCode: nextRole,
              warehouseIds: nextRole === 'ADMIN' ? [] : prev.warehouseIds,
            }));
            onClearEditError();
          }}
          options={roleOptions}
        />

        {member.is_owner && <p className="text-xs text-slate-500">{t('members.ownerHelp')}</p>}

        {draft.roleCode === 'ADMIN' ? (
          <>
            <Alert
              variant="warning"
              title={t('members.adminWarning')}
              message={t('members.adminHelp')}
            />
            {editError && <Alert variant="error" message={t(editError)} />}
          </>
        ) : (
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                {t('members.scope')} <span className="text-rose-500">*</span>
              </label>
              <span className="text-xs text-slate-500">
                {t('members.selectedWarehousesCount', { count: draft.warehouseIds.length })}
              </span>
            </div>

            {warehouses.length === 0 ? (
              <NoWarehouseNotice onNavigate={onClose} />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                {warehouses.map((warehouse) => (
                  <label
                    key={warehouse.id}
                    className="flex items-center gap-2 p-2.5 sm:p-2 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={draft.warehouseIds.includes(warehouse.id)}
                      disabled={member.is_owner || isSaving}
                      onChange={() => onToggleWarehouse(warehouse.id)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-mono font-semibold">{warehouse.code}</span>
                    <span className="text-slate-500 truncate">
                      {[warehouse.name, warehouse.country_code].filter(Boolean).join(' · ')}
                    </span>
                  </label>
                ))}
              </div>
            )}

            {editError && <Alert variant="error" message={t(editError)} className="mt-2" />}
          </div>
        )}
      </div>
    </Modal>
  );
};

export interface PromoteAdminConfirmModalProps {
  member: RemoteMember;
  draft: MemberDraft;
  error?: string | null;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const PromoteAdminConfirmModal: React.FC<PromoteAdminConfirmModalProps> = ({
  member,
  draft,
  error = null,
  isSaving,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      open
      onClose={onClose}
      title={t('members.confirmTitle')}
      description={t('members.confirmHelp')}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={isSaving} onClick={onConfirm}>
            {t('members.confirmSave')}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div>
            <p className="text-xs text-slate-500">{t('members.currentRole')}</p>
            <p className="mt-1 font-semibold text-slate-900">
              {t(`topbar.roleShort.${member.role_code}`)}
            </p>
          </div>
          <span className="text-slate-400 font-bold" aria-hidden="true">
            →
          </span>
          <div>
            <p className="text-xs text-slate-500">{t('members.newRole')}</p>
            <p className="mt-1 font-semibold text-blue-700">
              {t(`topbar.roleShort.${draft.roleCode}`)}
            </p>
          </div>
        </div>

        <Alert
          variant="warning"
          title={t('members.grantAdmin')}
          message={t('members.grantHelp')}
        />

        {error && <Alert variant="error" message={t(error)} />}
      </div>
    </Modal>
  );
};

export interface ToggleStatusConfirmModalProps {
  member: RemoteMember;
  warehouses: RemoteWarehouse[];
  reactivateWarehouseIds: string[];
  onToggleReactivateWarehouse: (warehouseId: string) => void;
  reactivateError: string | null;
  isUpdating: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const ToggleStatusConfirmModal: React.FC<ToggleStatusConfirmModalProps> = ({
  member,
  warehouses,
  reactivateWarehouseIds,
  onToggleReactivateWarehouse,
  reactivateError,
  isUpdating,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const isCurrentlyActive = member.membership_status === 'active';
  const needsWarehouseSelection =
    !isCurrentlyActive && member.role_code !== 'ADMIN' && member.warehouse_ids.length === 0;
  const blockedByNoWarehouses = needsWarehouseSelection && warehouses.length === 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={
        isCurrentlyActive
          ? t('members.confirmDeactivateTitle')
          : t('members.confirmActivateTitle')
      }
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isUpdating}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={isCurrentlyActive ? 'danger' : 'primary'}
            loading={isUpdating}
            disabled={blockedByNoWarehouses}
            onClick={onConfirm}
          >
            {isCurrentlyActive
              ? t('members.confirmDeactivateBtn')
              : t('members.confirmActivateBtn')}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
          <p className="font-semibold text-slate-900">{member.full_name || member.email}</p>
          <p className="text-xs text-slate-500 font-mono mt-0.5">{member.email}</p>
        </div>

        <Alert
          variant={isCurrentlyActive ? 'warning' : 'info'}
          message={
            isCurrentlyActive
              ? t('members.confirmDeactivateHelp')
              : t('members.confirmActivateHelp')
          }
        />

        {needsWarehouseSelection && (
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                {t('members.scope')} <span className="text-rose-500">*</span>
              </label>
              {warehouses.length > 0 && (
                <span className="text-xs text-slate-500">
                  {t('members.selectedWarehousesCount', { count: reactivateWarehouseIds.length })}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">{t('members.reactivateSelectWarehouse')}</p>

            {warehouses.length === 0 ? (
              <NoWarehouseNotice onNavigate={onClose} />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                {warehouses.map((warehouse) => (
                  <label
                    key={warehouse.id}
                    className="flex items-center gap-2 p-2.5 sm:p-2 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={reactivateWarehouseIds.includes(warehouse.id)}
                      onChange={() => onToggleReactivateWarehouse(warehouse.id)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-mono font-semibold">{warehouse.code}</span>
                    <span className="text-slate-500 truncate">
                      {[warehouse.name, warehouse.country_code].filter(Boolean).join(' · ')}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {reactivateError && <Alert variant="error" message={t(reactivateError)} />}
      </div>
    </Modal>
  );
};

export interface RemoveMemberModalProps {
  member: RemoteMember;
  companyName: string;
  confirmEmail: string;
  onConfirmEmailChange: (value: string) => void;
  error: string | null;
  removing: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const RemoveMemberModal: React.FC<RemoveMemberModalProps> = ({
  member,
  companyName,
  confirmEmail,
  onConfirmEmailChange,
  error,
  removing,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const isConfirmed =
    Boolean(member.email) &&
    confirmEmail.trim().toLowerCase() === member.email.toLowerCase();

  return (
    <Modal
      open
      title={t('companyOperations.remove')}
      closeOnBackdrop={false}
      onClose={() => {
        if (!removing) onClose();
      }}
      actions={
        <>
          <Button variant="secondary" disabled={removing} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={removing} disabled={!isConfirmed} onClick={onConfirm}>
            {t('companyOperations.remove')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
          <p className="font-semibold text-sm text-slate-900">{member.full_name || member.email}</p>
          <p className="text-xs text-slate-500 font-mono mt-0.5">{member.email}</p>
        </div>

        <Alert
          variant="warning"
          message={t('companyOperations.warning', {
            name: member.full_name,
            email: member.email,
            company: companyName,
            count: member.warehouse_ids.length,
          })}
        />

        {error && <Alert variant="error" message={t(error)} />}

        <Input
          label={t('companyOperations.confirmEmail')}
          value={confirmEmail}
          disabled={removing}
          placeholder={member.email}
          onChange={(event) => onConfirmEmailChange(event.target.value)}
        />
      </div>
    </Modal>
  );
};
