-- Security hardening for Auth, Onboarding, Invitations, RBAC, and RLS performance.
-- Addresses:
--   - Live Security Advisor 0028: revoke public/anon/authenticated execute on public.rls_auto_enable()
--   - SEC-H3: validate country/timezone/currency in public.create_company and pass them from onboard_company_international
--   - SEC-M2: block inviting emails that already belong to the company, cap open pending invitations, deduplicate warehouse_ids
--   - Live Performance Advisor 0001: add 7 covering indexes for foreign keys (including RLS hot-path user_warehouses)

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

create or replace function public.create_company(
  company_name text,
  company_slug text,
  country text default 'VN',
  currency text default 'VND',
  timezone_name text default 'Asia/Ho_Chi_Minh'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  actor uuid := auth.uid();
  normalized_country text := upper(btrim(coalesce(country, 'VN')));
  normalized_currency text := upper(btrim(coalesce(currency, 'VND')));
  normalized_timezone text := btrim(coalesce(timezone_name, 'Asia/Ho_Chi_Minh'));
begin
  if actor is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  perform public.validate_inventory_location(normalized_country, normalized_timezone);
  if normalized_currency !~ '^[A-Z]{3}$' then
    raise exception 'invalid company currency' using errcode = '22023';
  end if;

  perform 1 from public.profiles where id = actor and status = 'active' for update;
  if not found then
    raise exception 'active profile required' using errcode = '42501';
  end if;

  if exists (select 1 from public.memberships where user_id = actor) then
    select c.id into new_id
    from public.memberships m
    join public.companies c on c.id = m.company_id
    where m.user_id = actor
      and m.is_owner
      and c.slug = lower(btrim(company_slug))
      and c.name = btrim(company_name);
    if new_id is not null then
      return new_id;
    end if;
    raise exception 'user already belongs to a company' using errcode = '23505';
  end if;

  insert into public.companies (name, slug, country_code, default_currency, default_timezone)
  values (btrim(company_name), lower(btrim(company_slug)), normalized_country, normalized_currency, normalized_timezone)
  returning id into new_id;

  insert into public.memberships (user_id, company_id, role_code, is_owner)
  values (actor, new_id, 'ADMIN', true);

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id)
  values (new_id, actor, 'COMPANY_CREATED', 'company', new_id);

  return new_id;
end;
$$;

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
  normalized_country text := upper(btrim(coalesce(country, '')));
  normalized_currency text := upper(btrim(coalesce(currency, '')));
  normalized_timezone text := btrim(coalesce(timezone_name, ''));
  already_onboarded boolean := false;
begin
  perform public.validate_inventory_location(normalized_country, normalized_timezone);
  if normalized_currency !~ '^[A-Z]{3}$' then
    raise exception 'invalid company currency' using errcode = '22023';
  end if;

  -- Pass validated international settings through to create_company so companies stores them atomically.
  new_company_id := public.create_company(
    company_name,
    company_slug,
    normalized_country,
    normalized_currency,
    normalized_timezone
  );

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
  set
    industry_codes = array[normalized_industry],
    country_code = normalized_country,
    default_currency = normalized_currency,
    default_timezone = normalized_timezone,
    updated_at = now()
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
    jsonb_build_object(
      'industry_code', normalized_industry,
      'country_code', normalized_country,
      'default_currency', normalized_currency,
      'default_timezone', normalized_timezone
    )
  );

  return new_company_id;
end;
$$;

create or replace function public.create_company_invitation(
  invitee_email text,
  invited_role text,
  warehouse_ids uuid[] default '{}',
  expires_in_hours integer default 168
) returns table(invitation_id uuid, invitation_token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
  normalized_email text := lower(btrim(coalesce(invitee_email, '')));
  raw_token text := encode(extensions.gen_random_bytes(32), 'hex');
  role_exists boolean;
  dedup_warehouse_ids uuid[];
  open_invitation_count integer;
begin
  perform 1 from public.companies where id = current_company for update;
  if public.current_company_id() is distinct from current_company then
    raise exception 'active membership required' using errcode = '42501';
  end if;
  if actor is null or current_company is null or public.current_role() <> 'ADMIN' then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  if normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'valid invite email required' using errcode = '22023';
  end if;
  if expires_in_hours not between 1 and 720 then
    raise exception 'invitation expiry must be between 1 and 720 hours' using errcode = '22023';
  end if;

  select exists(select 1 from public.roles where code = invited_role) into role_exists;
  if not role_exists then
    raise exception 'valid role required' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.company_id = current_company
      and lower(p.email) = normalized_email
  ) then
    raise exception 'member already belongs to this company' using errcode = '23505';
  end if;

  if invited_role = 'ADMIN' then
    dedup_warehouse_ids := '{}';
  else
    select coalesce(array_agg(distinct assigned_id), '{}')
    into dedup_warehouse_ids
    from unnest(coalesce(warehouse_ids, '{}')) as assigned_id;

    if exists (
      select 1
      from unnest(dedup_warehouse_ids) as assigned_id
      where not exists (
        select 1 from public.warehouses w
        where w.id = assigned_id
          and w.company_id = current_company
          and w.status = 'active'
      )
    ) then
      raise exception 'warehouse must belong to the current company' using errcode = '23503';
    end if;

    if coalesce(cardinality(dedup_warehouse_ids), 0) = 0 then
      raise exception 'at least one active warehouse is required' using errcode = '22023';
    end if;
  end if;

  -- Revoke any prior open invitation for this email before counting open invitations.
  update public.invitations
  set revoked_at = now()
  where company_id = current_company
    and lower(email) = normalized_email
    and accepted_at is null
    and revoked_at is null;

  select count(*)
  into open_invitation_count
  from public.invitations
  where company_id = current_company
    and accepted_at is null
    and revoked_at is null
    and expires_at > now();

  if open_invitation_count >= 50 then
    raise exception 'too many pending invitations' using errcode = 'P0001';
  end if;

  insert into public.invitations as invitation (
    company_id,
    email,
    role_code,
    warehouse_ids,
    token_hash,
    invited_by,
    expires_at
  )
  values (
    current_company,
    normalized_email,
    invited_role,
    dedup_warehouse_ids,
    encode(extensions.digest(raw_token, 'sha256'), 'hex'),
    actor,
    now() + make_interval(hours => expires_in_hours)
  )
  returning invitation.id, invitation.expires_at into invitation_id, expires_at;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    current_company,
    actor,
    'MEMBER_INVITED',
    'invitation',
    invitation_id,
    jsonb_build_object(
      'email', normalized_email,
      'role_code', invited_role,
      'warehouse_ids', dedup_warehouse_ids
    )
  );

  invitation_token := raw_token;
  return next;
end;
$$;

-- Ensure explicit execute grants remain least-privilege after CREATE OR REPLACE.
revoke all on function public.create_company(text, text, text, text, text) from public, anon;
grant execute on function public.create_company(text, text, text, text, text) to authenticated;
revoke all on function public.onboard_company_international(text, text, text, text, text, text) from public, anon;
grant execute on function public.onboard_company_international(text, text, text, text, text, text) to authenticated;
revoke all on function public.create_company_invitation(text, text, uuid[], integer) from public, anon;
grant execute on function public.create_company_invitation(text, text, uuid[], integer) to authenticated;

-- Live Performance Advisor 0001: covering indexes for all unindexed foreign keys,
-- including RLS hot-path lookups on public.user_warehouses.
create index if not exists user_warehouses_company_user_idx
  on public.user_warehouses (company_id, user_id);
create index if not exists user_warehouses_company_warehouse_idx
  on public.user_warehouses (company_id, warehouse_id);
create index if not exists warehouses_company_region_idx
  on public.warehouses (company_id, region_id);
create index if not exists memberships_role_code_idx
  on public.memberships (role_code);
create index if not exists invitations_invited_by_idx
  on public.invitations (invited_by);
create index if not exists invitations_role_code_idx
  on public.invitations (role_code);
create index if not exists audit_logs_actor_user_idx
  on public.audit_logs (actor_user_id);
