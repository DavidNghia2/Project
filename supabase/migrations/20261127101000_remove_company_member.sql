alter table public.memberships add column membership_id uuid not null default gen_random_uuid() unique;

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
  perform 1 from public.companies where id = current_company for update;
  if public.current_company_id() is distinct from current_company then
    raise exception 'active membership required' using errcode = '42501';
  end if;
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
  if target.role_code = 'ADMIN' and target.user_id <> actor
    and (next_role_code <> 'ADMIN' or next_status <> target.status)
    and not exists (
      select 1 from public.memberships m where m.user_id = actor and m.company_id = current_company and m.is_owner
    ) then
    raise exception 'owner permission required to change another admin' using errcode = '42501';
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
    where not exists (select 1 from public.warehouses w where w.id = assigned_id and w.company_id = current_company and w.status = 'active')
  ) then
    raise exception 'warehouse must belong to the current company' using errcode = '23503';
  end if;

  -- Load currently preserved warehouse assignments for this member (within current company).
  select coalesce(array_agg(uw.warehouse_id order by uw.warehouse_id), '{}')
  into preserved_warehouse_ids
  from public.user_warehouses uw
  join public.warehouses w on w.id = uw.warehouse_id and w.company_id = current_company
  where uw.user_id = target_user_id and uw.company_id = current_company and w.status = 'active';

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

create or replace function public.transfer_company_ownership(target_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
begin
  perform 1 from public.companies where id = current_company for update;
  if public.current_company_id() is distinct from current_company then
    raise exception 'active membership required' using errcode = '42501';
  end if;
  if actor is null or current_company is null then
    raise exception 'active membership required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.memberships
    where user_id = actor and company_id = current_company and is_owner and role_code = 'ADMIN' and status = 'active'
  ) then
    raise exception 'owner permission required' using errcode = '42501';
  end if;
  if target_user_id = actor or not exists (
    select 1 from public.memberships
    where user_id = target_user_id and company_id = current_company and role_code = 'ADMIN' and status = 'active'
  ) then
    raise exception 'target must be another active admin in this company' using errcode = '22023';
  end if;

  update public.memberships set is_owner = false, updated_at = now()
  where user_id = actor and company_id = current_company;
  update public.memberships set is_owner = true, updated_at = now()
  where user_id = target_user_id and company_id = current_company;
  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id)
  values (current_company, actor, 'OWNERSHIP_TRANSFERRED', 'membership', target_user_id);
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
  normalized_email text := lower(btrim(invitee_email));
  raw_token text := encode(extensions.gen_random_bytes(32), 'hex');
  role_exists boolean;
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
    select 1 from unnest(coalesce(warehouse_ids, '{}')) as assigned_id
    where not exists (select 1 from public.warehouses w where w.id = assigned_id and w.company_id = current_company and w.status = 'active')
  ) then
    raise exception 'warehouse must belong to the current company' using errcode = '23503';
  end if;

  if invited_role <> 'ADMIN' and coalesce(cardinality(warehouse_ids), 0) = 0 then
    raise exception 'at least one active warehouse is required' using errcode = '22023';
  end if;
  update public.invitations
  set revoked_at = now()
  where company_id = current_company and lower(email) = normalized_email
    and accepted_at is null and revoked_at is null;

  insert into public.invitations as invitation (company_id, email, role_code, warehouse_ids, token_hash, invited_by, expires_at)
  values (
    current_company,
    normalized_email,
    invited_role,
    coalesce(warehouse_ids, '{}'),
    encode(extensions.digest(raw_token, 'sha256'), 'hex'),
    actor,
    now() + make_interval(hours => expires_in_hours)
  )
  returning invitation.id, invitation.expires_at into invitation_id, expires_at;

  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (current_company, actor, 'MEMBER_INVITED', 'invitation', invitation_id,
    jsonb_build_object('email', normalized_email, 'role_code', invited_role, 'warehouse_ids', warehouse_ids));

  invitation_token := raw_token;
  return next;
end;
$$;

create or replace function public.accept_invitation(invitation_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  invitation public.invitations%rowtype;
  invited_company uuid;
  actor_profile public.profiles%rowtype;
begin
  if actor is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  select * into actor_profile from public.profiles where id = actor and status = 'active';
  if not found then
    raise exception 'active profile required' using errcode = '42501';
  end if;
  select company_id into invited_company from public.invitations
  where token_hash = encode(extensions.digest(invitation_token, 'sha256'), 'hex');
  perform 1 from public.companies where id = invited_company and status = 'active' for update;
  if not found then
    raise exception 'invitation is invalid or expired' using errcode = '22023';
  end if;
  select * into invitation from public.invitations
  where token_hash = encode(extensions.digest(invitation_token, 'sha256'), 'hex')
  for update;
  if not found or invitation.accepted_at is not null or invitation.revoked_at is not null or invitation.expires_at <= now() then
    raise exception 'invitation is invalid or expired' using errcode = '22023';
  end if;
  if lower(actor_profile.email) <> lower(invitation.email) then
    raise exception 'invitation email does not match the signed-in account' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships where user_id = actor) then
    raise exception 'user already belongs to a company' using errcode = '23505';
  end if;

  if invitation.role_code <> 'ADMIN' and (
    cardinality(invitation.warehouse_ids) = 0 or exists (
      select 1 from unnest(invitation.warehouse_ids) as assigned_id
      where not exists (
        select 1 from public.warehouses w
        where w.id = assigned_id and w.company_id = invitation.company_id and w.status = 'active'
      )
    )
  ) then
    raise exception 'invitation is invalid or expired' using errcode = '22023';
  end if;
  insert into public.memberships (user_id, company_id, role_code)
  values (actor, invitation.company_id, invitation.role_code);
  if invitation.role_code <> 'ADMIN' then
    insert into public.user_warehouses (company_id, user_id, warehouse_id)
    select invitation.company_id, actor, assigned_id
    from unnest(invitation.warehouse_ids) as assigned_id;
  end if;
  update public.invitations set accepted_at = now() where id = invitation.id;
  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id)
  values (invitation.company_id, actor, 'INVITATION_ACCEPTED', 'membership', actor);
end;
$$;

create or replace function public.list_company_members_with_membership()
returns table(
  user_id uuid,
  full_name text,
  email text,
  role_code text,
  membership_status text,
  is_owner boolean,
  warehouse_ids uuid[],
  warehouse_codes text[],
  membership_id uuid
)
language sql stable security definer set search_path = '' as $$
  select
    m.user_id,
    p.full_name,
    p.email,
    m.role_code,
    m.status,
    m.is_owner,
    coalesce(array_agg(uw.warehouse_id) filter (where uw.warehouse_id is not null), '{}'),
    coalesce(array_agg(w.code) filter (where w.code is not null), '{}'),
    m.membership_id
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  left join public.user_warehouses uw on uw.user_id = m.user_id and uw.company_id = m.company_id
  left join public.warehouses w on w.id = uw.warehouse_id and w.company_id = m.company_id
  where m.company_id = public.current_company_id() and public.current_role() = 'ADMIN'
  group by m.user_id, p.full_name, p.email, m.role_code, m.status, m.is_owner, m.membership_id
  order by p.full_name;
$$;

create function public.remove_company_member(target_user_id uuid, target_membership_id uuid, request_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_company uuid := public.current_company_id();
  target public.memberships%rowtype;
  removed_email text;
  prior_action public.audit_logs%rowtype;
begin
  if actor is null or current_company is null or target_user_id = actor then
    raise exception 'member_remove_forbidden' using errcode = 'P0001';
  end if;
  perform 1 from public.companies where id = current_company for update;
  if public.current_company_id() is distinct from current_company or public.current_role() is distinct from 'ADMIN' then
    raise exception 'member_remove_forbidden' using errcode = 'P0001';
  end if;
  if target_user_id is null or target_membership_id is null or request_id is null then
    raise exception 'member_remove_changed' using errcode = 'P0001';
  end if;

  select * into prior_action from public.audit_logs
  where company_id = current_company and actor_user_id = actor and action = 'MEMBER_REMOVED'
    and metadata ->> 'request_id' = request_id::text;
  if found then
    if prior_action.entity_id = target_user_id and prior_action.metadata ->> 'membership_id' = target_membership_id::text then
      return;
    end if;
    raise exception 'member_remove_changed' using errcode = 'P0001';
  end if;
  select * into target from public.memberships
  where user_id = target_user_id and company_id = current_company and membership_id = target_membership_id
  for update;
  if not found then raise exception 'member_remove_changed' using errcode = 'P0001'; end if;
  if target.is_owner or (target.role_code = 'ADMIN' and not exists (
    select 1 from public.memberships m where m.company_id = current_company and m.user_id = actor and m.is_owner
  )) then
    raise exception 'member_remove_forbidden' using errcode = 'P0001';
  end if;
  if target.role_code = 'ADMIN' and target.status = 'active' and not exists (
    select 1 from public.memberships m join public.profiles p on p.id = m.user_id
    where m.company_id = current_company and m.user_id <> target_user_id
      and m.role_code = 'ADMIN' and m.status = 'active' and p.status = 'active'
  ) then
    raise exception 'member_remove_forbidden' using errcode = 'P0001';
  end if;

  select email into removed_email from public.profiles where id = target_user_id;
  update public.invitations set revoked_at = now()
  where company_id = current_company and lower(email) = lower(removed_email)
    and accepted_at is null and revoked_at is null;
  delete from public.memberships where membership_id = target_membership_id and company_id = current_company;
  insert into public.audit_logs (company_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (current_company, actor, 'MEMBER_REMOVED', 'membership', target_user_id,
    jsonb_build_object('request_id', request_id, 'membership_id', target_membership_id, 'role_code', target.role_code));
end;
$$;
revoke all on function public.list_company_members_with_membership(), public.remove_company_member(uuid,uuid,uuid) from public, anon;
grant execute on function public.list_company_members_with_membership(), public.remove_company_member(uuid,uuid,uuid) to authenticated;
