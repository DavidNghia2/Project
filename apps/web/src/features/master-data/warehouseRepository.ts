import { supabase } from '../../lib/supabase';
import type { MasterStatus, Warehouse, WarehouseFormData, WarehouseType } from './types';

interface RawWarehouseRow {
  id: string;
  code: string;
  name: string;
  status: string;
  created_at: string;
  updated_at: string;
  address?: string | null;
  country_code: string;
  timezone: string;
  city?: string;
  postal_code?: string;
  warehouse_regions?: { name: string } | null;
  region_name?: string | null;
  warehouse_type?: string | null;
  manager_name?: string | null;
  staff_count?: number | null;
  capacity_percent?: number | null;
  description?: string | null;
}

const VALID_TYPES = new Set<WarehouseType>(['main', 'regional', 'transit', 'reserve']);

function normalizeWarehouseType(value?: string | null): WarehouseType {
  const lower = (value ?? '').toLowerCase() as WarehouseType;
  return VALID_TYPES.has(lower) ? lower : 'regional';
}

function normalizeStatus(value?: string | null): MasterStatus {
  return value === 'inactive' ? 'inactive' : 'active';
}

export function mapRemoteWarehouse(row: RawWarehouseRow): Warehouse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    region: row.region_name?.trim() ?? '',
    country: row.country_code,
    timezone: row.timezone,
    city: row.city,
    postalCode: row.postal_code,
    groupName: row.warehouse_regions?.name,
    type: normalizeWarehouseType(row.warehouse_type),
    address: row.address ?? '',
    manager: row.manager_name ?? '',
    staffCount: typeof row.staff_count === 'number' ? row.staff_count : 0,
    capacityPercent: typeof row.capacity_percent === 'number' ? row.capacity_percent : 0,
    description: row.description?.trim() ? row.description : undefined,
    status: normalizeStatus(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type RpcCaller = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

const rpcClient = supabase as unknown as RpcCaller;

export async function fetchCompanyWarehouses(): Promise<{
  warehouses: Warehouse[];
  error: string | null;
}> {
  const { data, error } = await supabase
    .from('warehouses')
    .select('*, warehouse_regions(name)')
    .order('code', { ascending: true });

  if (error) {
    return { warehouses: [], error: error.message };
  }

  return {
    warehouses: ((data ?? []) as unknown as RawWarehouseRow[]).map(mapRemoteWarehouse),
    error: null,
  };
}

export async function createCompanyWarehouse(form: WarehouseFormData): Promise<{
  warehouse: Warehouse | null;
  errorCode?: string;
  errorMessage?: string;
}> {
  const { data, error } = await rpcClient.rpc('create_international_warehouse', {
    wh_country: form.country,
    wh_timezone: form.timezone,
    wh_city: form.city ?? '',
    wh_postal_code: form.postalCode ?? '',
    wh_group_name: form.groupName ?? '',
    wh_code: form.code.trim().toUpperCase(),
    wh_name: form.name.trim(),
    wh_region_name: form.region,
    wh_type: form.type,
    wh_address: form.address.trim(),
    wh_manager_name: form.manager.trim(),
    wh_staff_count: Number(form.staffCount) || 0,
    wh_capacity_percent: Number(form.capacityPercent) || 0,
    wh_description: form.description.trim(),
    wh_status: form.status,
  });

  if (error || !data) {
    return {
      warehouse: null,
      errorCode: error?.code,
      errorMessage: error?.message ?? 'Unable to create warehouse.',
    };
  }

  return { warehouse: { ...mapRemoteWarehouse(data as RawWarehouseRow), groupName: form.groupName?.trim() } };
}

export async function updateCompanyWarehouse(
  id: string,
  form: WarehouseFormData
): Promise<{
  warehouse: Warehouse | null;
  errorCode?: string;
  errorMessage?: string;
}> {
  const { data, error } = await rpcClient.rpc('update_international_warehouse', {
    wh_country: form.country,
    wh_timezone: form.timezone,
    wh_city: form.city ?? '',
    wh_postal_code: form.postalCode ?? '',
    wh_group_name: form.groupName ?? '',
    target_warehouse_id: id,
    wh_code: form.code.trim().toUpperCase(),
    wh_name: form.name.trim(),
    wh_region_name: form.region,
    wh_type: form.type,
    wh_address: form.address.trim(),
    wh_manager_name: form.manager.trim(),
    wh_staff_count: Number(form.staffCount) || 0,
    wh_capacity_percent: Number(form.capacityPercent) || 0,
    wh_description: form.description.trim(),
    wh_status: form.status,
  });

  if (error || !data) {
    return {
      warehouse: null,
      errorCode: error?.code,
      errorMessage: error?.message ?? 'Unable to update warehouse.',
    };
  }

  return { warehouse: { ...mapRemoteWarehouse(data as RawWarehouseRow), groupName: form.groupName?.trim() } };
}

export async function deleteCompanyWarehouse(
  id: string,
  forceUnassign = false
): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }> {
  const { error } = await rpcClient.rpc('delete_company_warehouse', {
    target_warehouse_id: id,
    force_unassign: forceUnassign,
  });

  if (error) {
    return {
      ok: false,
      errorCode: error.code,
      errorMessage: error.message ?? 'Unable to delete warehouse.',
    };
  }

  return { ok: true };
}
