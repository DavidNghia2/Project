-- Fix P1-1: preserve non-admin warehouse assignments on deactivation so members can be reactivated.
-- Fix P2-Spec-1: make onboard_company audit & timestamp update strictly idempotent on retry.

create or replace function public.update_company_member(
  target_user_id uuid,
  next_role_code text,
  next_status text,
  warehouse_ids uuid[] default '{}'
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
  target public.memberships%rowtype;
  active_admin_count integer;
  effective_warehouse_ids uuid[] := coalesce(warehouse_ids, '{}');
  preserved_warehouse_ids uuid[] := '{}';
begin
  if actor is null or current_company is null or public.current_role() <> 'ADMIN' then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  if next_role_code not in ('ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'VIEWER')
    or next_status not in ('active', 'inactive') then
    raise exception 'invalid membership values' using errcode = '22023';
  end if;

  select * into target from public.memberships where user_id = target_user_id and company_id = current_company for update;
  if not found then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if target.is_owner and (next_role_code <> 'ADMIN' or next_status <> 'active') then
    raise exception 'transfer ownership before changing the owner' using errcode = '23514';
  end if;

  perform 1 from public.memberships
  where company_id = current_company and role_code = 'ADMIN' and status = 'active'
  for update;
  if target.role_code = 'ADMIN' and target.status = 'active'
    and (next_role_code <> 'ADMIN' or next_status <> 'active') then
    select count(*) into active_admin_count from public.memberships
    where company_id = current_company and role_code = 'ADMIN' and status = 'active';
    if active_admin_count <= 1 then
      raise exception 'at least one active admin is required' using errcode = '23514';
    end if;
  end if;

  if exists (
    select 1 from unnest(effective_warehouse_ids) as assigned_id
    where not exists (select 1 from public.warehouses w where w.id = assigned_id and w.company_id = current_company)
  ) then
    raise exception 'warehouse must belong to the current company' using errcode = '23503';
  end if;

  -- Load currently preserved warehouse assignments for this member (within current company).
  select coalesce(array_agg(uw.warehouse_id order by uw.warehouse_id), '{}')
  into preserved_warehouse_ids
  from public.user_warehouses uw
  join public.warehouses w on w.id = uw.warehouse_id and w.company_id = current_company
  where uw.user_id = target_user_id and uw.company_id = current_company;

  -- Non-admin active members must have at least one valid warehouse (either supplied or preserved).
  if next_status = 'active' and next_role_code <> 'ADMIN' then
    if cardinality(effective_warehouse_ids) = 0 then
      effective_warehouse_ids := preserved_warehouse_ids;
    end if;
    if cardinality(effective_warehouse_ids) = 0 then
      raise exception 'at least one warehouse is required for non-admin roles' using errcode = '23514';
    end if;
  end if;

  update public.memberships
  set role_code = next_role_code, status = next_status, updated_at = now()
  where user_id = target_user_id and company_id = current_company;

  if next_role_code = 'ADMIN' then
    delete from public.user_warehouses where user_id = target_user_id and company_id = current_company;
    effective_warehouse_ids := '{}';
  elsif next_status = 'active' then
    delete from public.user_warehouses where user_id = target_user_id and company_id = current_company;
    insert into public.user_warehouses (company_id, user_id, warehouse_id)
    select distinct current_company, target_user_id, assigned_id
    from unnest(effective_warehouse_ids) as assigned_id;
  else
    -- Deactivating a non-admin member preserves existing warehouse assignments so reactivation works cleanly.
    -- Access remains blocked because current_company_id() and get_my_access_context() require membership.status = 'active'.
    if cardinality(effective_warehouse_ids) > 0 then
      delete from public.user_warehouses where user_id = target_user_id and company_id = current_company;
      insert into public.user_warehouses (company_id, user_id, warehouse_id)
      select distinct current_company, target_user_id, assigned_id
      from unnest(effective_warehouse_ids) as assigned_id;
    else
      effective_warehouse_ids := preserved_warehouse_ids;
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    current_company,
    actor,
    'MEMBER_UPDATED',
    'membership',
    target_user_id,
    jsonb_build_object(
      'role_code', next_role_code,
      'status', next_status,
      'warehouse_ids', effective_warehouse_ids
    )
  );
end;
$$;

create or replace function public.onboard_company(
  company_name text,
  company_slug text,
  industry_code text default 'GENERAL'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_company_id uuid;
  normalized_industry text := coalesce(nullif(upper(btrim(industry_code)), ''), 'GENERAL');
  already_onboarded boolean := false;
begin
  -- create_company locks the caller's profile row FOR UPDATE and returns the existing company_id on retry.
  new_company_id := public.create_company(company_name, company_slug);

  select exists (
    select 1
    from public.audit_logs
    where company_id = new_company_id
      and action = 'COMPANY_ONBOARDED'
  ) into already_onboarded;

  if already_onboarded then
    return new_company_id;
  end if;

  update public.companies
  set industry_codes = array[normalized_industry], updated_at = now()
  where id = new_company_id;

  insert into public.categories (company_id, code, name)
  values
    (new_company_id, 'GENERAL', 'Hàng hóa chung'),
    (new_company_id, 'SUPPLIES', 'Vật tư')
  on conflict (company_id, code) do nothing;

  insert into public.units (company_id, code, name, symbol, allows_decimal)
  values
    (new_company_id, 'PIECE', 'Cái', 'cái', false),
    (new_company_id, 'CARTON', 'Thùng', 'thùng', false),
    (new_company_id, 'KILOGRAM', 'Kilogram', 'kg', true)
  on conflict (company_id, code) do nothing;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new_company_id,
    auth.uid(),
    'COMPANY_ONBOARDED',
    'company',
    new_company_id,
    jsonb_build_object('industry_code', normalized_industry)
  );

  return new_company_id;
end;
$$;
