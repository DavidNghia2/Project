-- International location support. Existing warehouse values are preserved.
alter table public.warehouses
  add column city text not null default '',
  add column postal_code text not null default '';

create function public.validate_inventory_location(country text, zone text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if country is null or not country = any(string_to_array('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW', ' ')) then
    raise exception 'invalid location country' using errcode = '22023';
  end if;
  if zone is null or not (zone = 'UTC' or (zone like '%/%' and zone not like 'Etc/%'))
    or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then
    raise exception 'invalid location timezone' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.validate_inventory_location(text, text) from public, anon, authenticated;

create function public.resolve_warehouse_group(company uuid, group_name text) returns uuid
language plpgsql set search_path = '' as $$
declare result uuid;
begin
  if nullif(btrim(group_name), '') is null then return null; end if;
  if length(btrim(group_name)) > 120 then
    raise exception 'warehouse group name is too long' using errcode = '22023';
  end if;
  insert into public.warehouse_regions (company_id, name)
  values (company, btrim(group_name))
  on conflict (company_id, name) do nothing;
  select id into result from public.warehouse_regions where company_id = company and name = btrim(group_name);
  return result;
end;
$$;
revoke all on function public.resolve_warehouse_group(uuid,text) from public, anon, authenticated;

create or replace function public.onboard_company_international(
  company_name text,
  company_slug text,
  industry_code text,
  country text,
  timezone_name text,
  currency text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_company_id uuid;
  normalized_industry text := coalesce(nullif(upper(btrim(industry_code)), ''), 'GENERAL');
  already_onboarded boolean := false;
begin
  perform public.validate_inventory_location(country, timezone_name);
  if currency is null or currency !~ '^[A-Z]{3}$' then
    raise exception 'invalid company currency' using errcode = '22023';
  end if;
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
create or replace function public.create_international_warehouse(
  wh_code text,
  wh_name text,
  wh_region_name text,
  wh_type text,
  wh_address text,
  wh_manager_name text,
  wh_staff_count integer,
  wh_capacity_percent integer,
  wh_description text,
  wh_status text,
  wh_country text,
  wh_timezone text,
  wh_city text,
  wh_postal_code text,
  wh_group_name text default null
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
  perform public.validate_inventory_location(wh_country, wh_timezone);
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
    region_name, country_code, timezone, city, postal_code, region_id,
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
    btrim(coalesce(wh_region_name, '')), wh_country, wh_timezone, btrim(coalesce(wh_city, '')), btrim(coalesce(wh_postal_code, '')), public.resolve_warehouse_group(current_company, wh_group_name),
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

create or replace function public.update_international_warehouse(
  target_warehouse_id uuid,
  wh_code text,
  wh_name text,
  wh_region_name text,
  wh_type text,
  wh_address text,
  wh_manager_name text,
  wh_staff_count integer,
  wh_capacity_percent integer,
  wh_description text,
  wh_status text,
  wh_country text,
  wh_timezone text,
  wh_city text,
  wh_postal_code text,
  wh_group_name text default null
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
  perform public.validate_inventory_location(wh_country, wh_timezone);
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

  perform 1 from public.companies where id = current_company for update;
  if public.current_role() is distinct from 'ADMIN' then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  if normalized_status = 'inactive' and exists (
    select 1 from public.user_warehouses uw
    join public.memberships m on m.company_id = uw.company_id and m.user_id = uw.user_id
    where uw.company_id = current_company and uw.warehouse_id = target_warehouse_id
      and m.status = 'active' and m.role_code <> 'ADMIN'
      and not exists (
        select 1 from public.user_warehouses other
        join public.warehouses w on w.company_id = other.company_id and w.id = other.warehouse_id
        where other.company_id = uw.company_id and other.user_id = uw.user_id
          and w.status = 'active' and w.id <> target_warehouse_id
      )
  ) then
    raise exception 'reassign members before closing their last warehouse' using errcode = '23514';
  end if;
  update public.warehouses
  set
    code = normalized_code,
    name = normalized_name,
    region_name = btrim(coalesce(wh_region_name, '')),
    country_code = wh_country,
    timezone = wh_timezone,
    city = btrim(coalesce(wh_city, '')),
    postal_code = btrim(coalesce(wh_postal_code, '')),
    region_id = case when wh_group_name is null then region_id else public.resolve_warehouse_group(current_company, wh_group_name) end,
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
  perform 1 from public.companies where id = current_company for update;
  if public.current_company_id() is distinct from current_company then
    raise exception 'active membership required' using errcode = '42501';
  end if;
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

  if assigned_member_count > 0 then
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

revoke all on function public.onboard_company_international(text,text,text,text,text,text) from public, anon;
grant execute on function public.onboard_company_international(text,text,text,text,text,text) to authenticated;
revoke all on function public.create_international_warehouse(text,text,text,text,text,text,integer,integer,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.create_international_warehouse(text,text,text,text,text,text,integer,integer,text,text,text,text,text,text,text) to authenticated;
revoke all on function public.update_international_warehouse(uuid,text,text,text,text,text,text,integer,integer,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.update_international_warehouse(uuid,text,text,text,text,text,text,integer,integer,text,text,text,text,text,text,text) to authenticated;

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
language plpgsql security invoker set search_path = '' as $$
declare location public.warehouses%rowtype;
begin
  select * into location from public.warehouses where id = target_warehouse_id;
  if not found then raise exception 'warehouse not found' using errcode = 'P0002'; end if;
  return public.update_international_warehouse(
    target_warehouse_id, wh_code, wh_name, wh_region_name, wh_type, wh_address, wh_manager_name,
    wh_staff_count, wh_capacity_percent, wh_description, wh_status,
    location.country_code, location.timezone, location.city, location.postal_code
  );
end;
$$;

create or replace function public.get_my_access_context() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'profile', jsonb_build_object('email', p.email, 'full_name', p.full_name, 'status', p.status),
    'access', case
      when p.status <> 'active' then 'inactive'
      when m.user_id is null then 'no-company'
      when m.status <> 'active' then 'inactive'
      when c.id is null then 'suspended'
      else 'ready'
    end,
    'company', case when c.id is not null then
      jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'country', c.country_code, 'timezone', c.default_timezone, 'currency', c.default_currency)
    end,
    'role', case when c.id is not null then m.role_code end,
    'owner', coalesce(c.id is not null and m.is_owner, false),
    'warehouses', coalesce((
      select jsonb_agg(w.code order by w.code)
      from public.warehouses w
      where w.company_id = c.id and w.status = 'active'
    ), '[]'::jsonb)
  )
  from public.profiles p
  left join public.memberships m on m.user_id = p.id
  left join public.companies c on c.id = m.company_id
    and c.status = 'active' and m.status = 'active' and p.status = 'active'
  where p.id = (select auth.uid());
$$;
