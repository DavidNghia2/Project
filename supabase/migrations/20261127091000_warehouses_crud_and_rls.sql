-- Fix P1-2 (D5 Warehouses): persist company warehouses in Supabase with tenant isolation,
-- admin RBAC checks, reference guards, and audit logging so newly onboarded companies can
-- create real warehouses and invite non-Admin members from the UI.

alter table public.warehouses
  add column if not exists address text not null default '',
  add column if not exists region_name text not null default '',
  add column if not exists warehouse_type text not null default 'regional'
    check (warehouse_type in ('main', 'regional', 'transit', 'reserve')),
  add column if not exists manager_name text not null default '',
  add column if not exists staff_count integer not null default 0 check (staff_count >= 0),
  add column if not exists capacity_percent integer not null default 0 check (capacity_percent between 0 and 100),
  add column if not exists description text not null default '';

create or replace function public.create_company_warehouse(
  wh_code text,
  wh_name text,
  wh_region_name text default '',
  wh_type text default 'regional',
  wh_address text default '',
  wh_manager_name text default '',
  wh_staff_count integer default 0,
  wh_capacity_percent integer default 0,
  wh_description text default '',
  wh_status text default 'active'
) returns public.warehouses
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
  normalized_code text := upper(btrim(coalesce(wh_code, '')));
  normalized_name text := btrim(coalesce(wh_name, ''));
  normalized_type text := lower(btrim(coalesce(wh_type, 'regional')));
  normalized_status text := lower(btrim(coalesce(wh_status, 'active')));
  created_row public.warehouses%rowtype;
begin
  if actor is null or current_company is null or public.current_role() <> 'ADMIN' then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  if length(normalized_code) < 2 or length(normalized_code) > 32 then
    raise exception 'warehouse code must be between 2 and 32 characters' using errcode = '22023';
  end if;
  if length(normalized_name) < 2 or length(normalized_name) > 160 then
    raise exception 'warehouse name must be between 2 and 160 characters' using errcode = '22023';
  end if;
  if normalized_type not in ('main', 'regional', 'transit', 'reserve') then
    raise exception 'invalid warehouse type' using errcode = '22023';
  end if;
  if normalized_status not in ('active', 'inactive') then
    raise exception 'invalid warehouse status' using errcode = '22023';
  end if;

  insert into public.warehouses (
    company_id,
    code,
    name,
    region_name,
    warehouse_type,
    address,
    manager_name,
    staff_count,
    capacity_percent,
    description,
    status
  ) values (
    current_company,
    normalized_code,
    normalized_name,
    btrim(coalesce(wh_region_name, '')),
    normalized_type,
    btrim(coalesce(wh_address, '')),
    btrim(coalesce(wh_manager_name, '')),
    greatest(0, coalesce(wh_staff_count, 0)),
    least(100, greatest(0, coalesce(wh_capacity_percent, 0))),
    btrim(coalesce(wh_description, '')),
    normalized_status
  )
  returning * into created_row;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    current_company,
    actor,
    'WAREHOUSE_CREATED',
    'warehouse',
    created_row.id,
    jsonb_build_object('code', created_row.code, 'name', created_row.name, 'status', created_row.status)
  );

  return created_row;
end;
$$;

create or replace function public.update_company_warehouse(
  target_warehouse_id uuid,
  wh_code text,
  wh_name text,
  wh_region_name text default '',
  wh_type text default 'regional',
  wh_address text default '',
  wh_manager_name text default '',
  wh_staff_count integer default 0,
  wh_capacity_percent integer default 0,
  wh_description text default '',
  wh_status text default 'active'
) returns public.warehouses
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
  normalized_code text := upper(btrim(coalesce(wh_code, '')));
  normalized_name text := btrim(coalesce(wh_name, ''));
  normalized_type text := lower(btrim(coalesce(wh_type, 'regional')));
  normalized_status text := lower(btrim(coalesce(wh_status, 'active')));
  updated_row public.warehouses%rowtype;
begin
  if actor is null or current_company is null or public.current_role() <> 'ADMIN' then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  if length(normalized_code) < 2 or length(normalized_code) > 32 then
    raise exception 'warehouse code must be between 2 and 32 characters' using errcode = '22023';
  end if;
  if length(normalized_name) < 2 or length(normalized_name) > 160 then
    raise exception 'warehouse name must be between 2 and 160 characters' using errcode = '22023';
  end if;
  if normalized_type not in ('main', 'regional', 'transit', 'reserve') then
    raise exception 'invalid warehouse type' using errcode = '22023';
  end if;
  if normalized_status not in ('active', 'inactive') then
    raise exception 'invalid warehouse status' using errcode = '22023';
  end if;

  update public.warehouses
  set
    code = normalized_code,
    name = normalized_name,
    region_name = btrim(coalesce(wh_region_name, '')),
    warehouse_type = normalized_type,
    address = btrim(coalesce(wh_address, '')),
    manager_name = btrim(coalesce(wh_manager_name, '')),
    staff_count = greatest(0, coalesce(wh_staff_count, 0)),
    capacity_percent = least(100, greatest(0, coalesce(wh_capacity_percent, 0))),
    description = btrim(coalesce(wh_description, '')),
    status = normalized_status,
    updated_at = now()
  where id = target_warehouse_id and company_id = current_company
  returning * into updated_row;

  if not found then
    raise exception 'warehouse not found' using errcode = 'P0002';
  end if;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    current_company,
    actor,
    'WAREHOUSE_UPDATED',
    'warehouse',
    updated_row.id,
    jsonb_build_object('code', updated_row.code, 'name', updated_row.name, 'status', updated_row.status)
  );

  return updated_row;
end;
$$;

create or replace function public.delete_company_warehouse(
  target_warehouse_id uuid,
  force_unassign boolean default false
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
  existing_wh public.warehouses%rowtype;
  assigned_member_count integer := 0;
begin
  if actor is null or current_company is null or public.current_role() <> 'ADMIN' then
    raise exception 'admin permission required' using errcode = '42501';
  end if;

  select * into existing_wh
  from public.warehouses
  where id = target_warehouse_id and company_id = current_company
  for update;

  if not found then
    raise exception 'warehouse not found' using errcode = 'P0002';
  end if;

  select count(*) into assigned_member_count
  from public.user_warehouses
  where warehouse_id = target_warehouse_id and company_id = current_company;

  if assigned_member_count > 0 and not coalesce(force_unassign, false) then
    raise exception 'warehouse is currently assigned to members' using errcode = '23503';
  end if;

  delete from public.warehouses
  where id = target_warehouse_id and company_id = current_company;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    current_company,
    actor,
    'WAREHOUSE_DELETED',
    'warehouse',
    existing_wh.id,
    jsonb_build_object('code', existing_wh.code, 'name', existing_wh.name, 'force_unassign', coalesce(force_unassign, false))
  );
end;
$$;

revoke all on function public.create_company_warehouse(text, text, text, text, text, text, integer, integer, text, text) from public, anon;
revoke all on function public.update_company_warehouse(uuid, text, text, text, text, text, text, integer, integer, text, text) from public, anon;
revoke all on function public.delete_company_warehouse(uuid, boolean) from public, anon;
grant execute on function public.create_company_warehouse(text, text, text, text, text, text, integer, integer, text, text) to authenticated;
grant execute on function public.update_company_warehouse(uuid, text, text, text, text, text, text, integer, integer, text, text) to authenticated;
grant execute on function public.delete_company_warehouse(uuid, boolean) to authenticated;
