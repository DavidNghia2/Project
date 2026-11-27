-- Run only on a test database. Every fixture is rolled back.
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000911', 'international-owner@example.test', '{}'),
  ('00000000-0000-4000-8000-000000000912', 'international-viewer@example.test', '{}'),
  ('00000000-0000-4000-8000-000000000913', 'international-other@example.test', '{}');

set local role authenticated;
do $$
declare
  owner_id constant uuid := '00000000-0000-4000-8000-000000000911';
  viewer_id constant uuid := '00000000-0000-4000-8000-000000000912';
  other_id constant uuid := '00000000-0000-4000-8000-000000000913';
  request_id constant uuid := '00000000-0000-4000-8000-000000000914';
  company_a uuid;
  company_b uuid;
  wh_a public.warehouses;
  wh_b public.warehouses;
  invite_token text;
  old_invite_token text;
  member_id uuid;
begin
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  company_a := public.onboard_company_international('International A', 'international-a-verification', 'GENERAL', 'US', 'America/New_York', 'USD');
  if company_a is distinct from public.onboard_company_international('International A', 'international-a-verification', 'GENERAL', 'US', 'America/New_York', 'USD') then
    raise exception 'onboarding retry did not return the original company';
  end if;
  if (select count(*) from public.audit_logs where company_id = company_a and action = 'COMPANY_ONBOARDED') <> 1 then
    raise exception 'onboarding audit was duplicated';
  end if;
  wh_a := public.create_international_warehouse('A1', 'New York warehouse', 'NY', 'main', 'Test address', '', 1, 0, '', 'active', 'US', 'America/New_York', 'New York', '00501', 'East group');
  if wh_a.country_code <> 'US' or wh_a.timezone <> 'America/New_York' or wh_a.postal_code <> '00501' then
    raise exception 'warehouse location did not persist';
  end if;
  if not exists (select 1 from public.warehouse_regions where id = wh_a.region_id and company_id = company_a and name = 'East group') then
    raise exception 'internal warehouse group did not persist';
  end if;
  perform public.create_international_warehouse('A2', 'Ho Chi Minh warehouse', '', 'regional', '', '', 0, 0, '', 'active', 'VN', 'Asia/Ho_Chi_Minh', 'Ho Chi Minh City', '');

  perform set_config('request.jwt.claim.sub', other_id::text, true);
  company_b := public.onboard_company_international('International B', 'international-b-verification', 'GENERAL', 'SG', 'Asia/Singapore', 'SGD');
  wh_b := public.create_international_warehouse('A1', 'Singapore warehouse', '', 'main', '', '', 0, 0, '', 'active', 'SG', 'Asia/Singapore', 'Singapore', '');
  if company_a = company_b or exists (select 1 from public.warehouses where id = wh_a.id) then
    raise exception 'warehouse visibility crossed companies';
  end if;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  begin
    perform public.create_company_invitation('international-viewer@example.test', 'VIEWER', array[wh_b.id]);
    raise exception 'cross-company assignment unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;
  select invitation_token into invite_token
  from public.create_company_invitation('international-viewer@example.test', 'VIEWER', array[wh_a.id]);
  perform set_config('request.jwt.claim.sub', viewer_id::text, true);
  perform public.accept_invitation(invite_token);
  if (select count(*) from public.warehouses) <> 1 or not exists (select 1 from public.warehouses where id = wh_a.id) then
    raise exception 'viewer scope did not match assignment';
  end if;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  select membership_id into member_id from public.list_company_members_with_membership() where user_id = viewer_id;
  perform public.update_company_member(viewer_id, 'VIEWER', 'inactive', '{}');
  perform public.update_company_member(viewer_id, 'VIEWER', 'active', '{}');
  begin
    perform public.update_international_warehouse(wh_a.id, 'A1', wh_a.name, 'NY', 'main', '', '', 0, 0, '', 'inactive', 'US', 'America/New_York', 'New York', '00501');
    raise exception 'closing the last active assigned warehouse unexpectedly succeeded';
  exception when check_violation then null;
  end;
  select invitation_token into old_invite_token
  from public.create_company_invitation('international-viewer@example.test', 'VIEWER', array[wh_a.id]);
  perform public.remove_company_member(viewer_id, member_id, request_id);
  perform public.remove_company_member(viewer_id, member_id, request_id);
  if (select count(*) from public.audit_logs where action = 'MEMBER_REMOVED' and entity_id = viewer_id) <> 1 then
    raise exception 'removal audit was duplicated';
  end if;

  perform set_config('request.jwt.claim.sub', viewer_id::text, true);
  if public.current_company_id() is not null or exists (select 1 from public.warehouses)
    or (public.get_my_access_context()->>'access') is distinct from 'no-company' then
    raise exception 'removed member still has company access';
  end if;
  begin
    perform public.accept_invitation(old_invite_token);
    raise exception 'revoked invitation unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  select invitation_token into invite_token
  from public.create_company_invitation('international-viewer@example.test', 'VIEWER', array[wh_a.id]);
  perform set_config('request.jwt.claim.sub', viewer_id::text, true);
  perform public.accept_invitation(invite_token);
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  begin
    perform public.remove_company_member(viewer_id, member_id, gen_random_uuid());
    raise exception 'stale membership removal unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'member_remove_changed' then raise; end if;
  end;
  if not exists (select 1 from public.list_company_members_with_membership() where user_id = viewer_id and membership_id <> member_id) then
    raise exception 'fresh membership was not retained';
  end if;
end;
$$;
reset role;

rollback;
select 'international warehouse and member-removal verification passed' as result;
