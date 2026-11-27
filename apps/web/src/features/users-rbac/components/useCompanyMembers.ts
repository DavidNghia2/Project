import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import type { RoleCode } from '../types';
import { functionErrorMessage } from '../../onboarding/functionError';

export interface RemoteMember {
  membership_id?: string;
  user_id: string;
  full_name: string;
  email: string;
  role_code: RoleCode;
  membership_status: 'active' | 'inactive';
  is_owner: boolean;
  warehouse_ids: string[];
  warehouse_codes: string[];
}

export interface RemoteWarehouse {
  country_code?: string;
  id: string;
  code: string;
  name: string;
}

export interface MemberDraft {
  roleCode: RoleCode;
  warehouseIds: string[];
}

export interface MemberNotice {
  key: string;
  name?: string;
}

export type AdminUsersInvokeResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; errorKey: string; rawMessage?: string };

function mapAdminUsersErrorKey(action: unknown, message: string): string {
  const normalized = message.trim().toLowerCase();
  if (action === 'remove-member') {
    if (normalized === 'member_remove_forbidden') return 'companyOperations.forbidden';
    if (normalized === 'member_remove_changed') return 'companyOperations.changed';
  }
  if (normalized.includes('valid invite email required') || normalized.includes('invalid email')) {
    return 'members.invalidEmail';
  }
  if (normalized.includes('member already belongs to this company')) {
    return 'members.alreadyMember';
  }
  if (normalized.includes('too many pending invitations')) {
    return 'members.tooManyInvitations';
  }
  if (normalized.includes('owner permission required')) {
    return 'companyOperations.forbidden';
  }
  if (
    normalized.includes('at least one warehouse is required') ||
    normalized.includes('at least one active warehouse is required')
  ) {
    return 'members.warehouseRequired';
  }
  if (normalized.includes('transfer ownership before changing the owner')) {
    return 'members.ownerHelp';
  }
  return 'members.actionError';
}

async function fetchRemoteMembersData() {
  const [memberResult, warehouseResult] = await Promise.all([
    supabase.rpc('list_company_members_with_membership').then((result) =>
      result.error?.code === 'PGRST202' ? supabase.rpc('list_company_members') : result
    ),
    supabase.from('warehouses').select('id, code, name, country_code').eq('status', 'active').order('code'),
  ]);
  return {
    hasError: Boolean(memberResult.error || warehouseResult.error),
    members: (memberResult.data ?? []) as RemoteMember[],
    warehouses: (warehouseResult.data ?? []) as RemoteWarehouse[],
  };
}

export function useCompanyMembers() {
  const [members, setMembers] = useState<RemoteMember[]>([]);
  const [warehouses, setWarehouses] = useState<RemoteWarehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<MemberNotice | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setLoading(true);
      setError(null);
    }
    const result = await fetchRemoteMembersData();
    if (result.hasError && !options?.silent) setError('members.loadError');
    if (!result.hasError) {
      setMembers(result.members);
      setWarehouses(result.warehouses);
    }
    if (!options?.silent) {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchRemoteMembersData().then((result) => {
      if (cancelled) return;
      if (result.hasError) setError('members.loadError');
      setMembers(result.members);
      setWarehouses(result.warehouses);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const invokeAdminUsers = useCallback(
    async (
      body: Record<string, unknown>,
      options?: { suppressPageError?: boolean }
    ): Promise<AdminUsersInvokeResult> => {
      if (!options?.suppressPageError) {
        setError(null);
        setNotice(null);
      }
      const { data, error: invokeError } = await supabase.functions.invoke('admin-users', { body });
      if (invokeError) {
        const rawMessage = await functionErrorMessage(invokeError);
        const errorKey = mapAdminUsersErrorKey(body.action, rawMessage);
        if (!options?.suppressPageError) {
          setError(errorKey);
        }
        return { ok: false, errorKey, rawMessage };
      }
      return { ok: true, data: (data ?? {}) as Record<string, unknown> };
    },
    []
  );

  const stats = useMemo(
    () => ({
      total: members.length,
      active: members.filter((m) => m.membership_status === 'active').length,
      inactive: members.filter((m) => m.membership_status === 'inactive').length,
      admins: members.filter((m) => m.role_code === 'ADMIN').length,
    }),
    [members]
  );

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return members.filter((member) => {
      const matchesSearch =
        !query ||
        member.full_name?.toLowerCase().includes(query) ||
        member.email?.toLowerCase().includes(query);
      const matchesRole = roleFilter === 'ALL' || member.role_code === roleFilter;
      const matchesStatus = statusFilter === 'ALL' || member.membership_status === statusFilter;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [members, search, roleFilter, statusFilter]);

  const hasActiveFilters =
    search.trim() !== '' || roleFilter !== 'ALL' || statusFilter !== 'ALL';

  const resetFilters = useCallback(() => {
    setSearch('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
  }, []);

  return {
    members,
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
  };
}
