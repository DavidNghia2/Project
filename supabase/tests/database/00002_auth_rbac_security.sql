begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(48);

-- 1. Covering indexes for foreign keys (Live Performance Advisor 0001)
select has_index('public', 'user_warehouses', 'user_warehouses_company_user_idx', 'user_warehouses (company_id, user_id) index exists');
select has_index('public', 'user_warehouses', 'user_warehouses_company_warehouse_idx', 'user_warehouses (company_id, warehouse_id) index exists');
select has_index('public', 'warehouses', 'warehouses_company_region_idx', 'warehouses (company_id, region_id) index exists');
select has_index('public', 'memberships', 'memberships_role_code_idx', 'memberships (role_code) index exists');
select has_index('public', 'invitations', 'invitations_invited_by_idx', 'invitations (invited_by) index exists');
select has_index('public', 'invitations', 'invitations_role_code_idx', 'invitations (role_code) index exists');
select has_index('public', 'audit_logs', 'audit_logs_actor_user_idx', 'audit_logs (actor_user_id) index exists');

-- Fixture auth identities (global profiles auto-created by trigger)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-owner-a@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-admin-a1@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-admin-a2@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-mgr-a@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-staff-a@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-viewer-a@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-owner-b@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-invitee@example.test', '', now()),
  ('10000000-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-bad-country@example.test', '', now());

-- 2. International Onboarding & create_company direct validation (SEC-H3)
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000009', true);
select throws_ok(
  $$select public.create_company('Bad Country Co', 'bad-country-co', 'ZZ', 'USD', 'UTC')$$,
  '22023',
  'invalid location country',
  'create_company rejects invalid ISO country directly'
);
select throws_ok(
  $$select public.create_company('Bad Currency Co', 'bad-currency-co', 'US', '123', 'UTC')$$,
  '22023',
  'invalid company currency',
  'create_company rejects invalid currency directly'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.onboard_company_international('Sec Company A', 'sec-company-a', 'RETAIL', 'JP', 'Asia/Tokyo', 'JPY')$$,
  'owner A onboards international company in JP/JPY/Asia/Tokyo'
);
-- Retry must be idempotent without duplicating COMPANY_ONBOARDED audit log
select lives_ok(
  $$select public.onboard_company_international('Sec Company A', 'sec-company-a', 'RETAIL', 'JP', 'Asia/Tokyo', 'JPY')$$,
  'international onboarding retry is idempotent'
);
reset role;

select is(
  (select row(country_code, default_currency, default_timezone)::text from public.companies where slug = 'sec-company-a'),
  '(JP,JPY,Asia/Tokyo)',
  'onboard_company_international persists country_code, default_currency, and default_timezone'
);
select is(
  (select count(*)::integer from public.audit_logs al join public.companies c on c.id = al.company_id where c.slug = 'sec-company-a' and al.action = 'COMPANY_ONBOARDED'),
  1,
  'onboarding retry does not duplicate COMPANY_ONBOARDED audit log'
);

-- Onboard Company B
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000007', true);
select lives_ok(
  $$select public.onboard_company_international('Sec Company B', 'sec-company-b', 'GENERAL', 'US', 'America/New_York', 'USD')$$,
  'owner B onboards separate tenant company B'
);
reset role;

-- Create warehouses in Company A and Company B
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select public.create_international_warehouse('WHA-1', 'Warehouse A1', 'Tokyo', 'main', 'Addr A1', 'Mgr', 5, 40, '', 'active', 'JP', 'Asia/Tokyo', 'Tokyo', '100-0001', 'East');
select public.create_international_warehouse('WHA-2', 'Warehouse A2', 'Osaka', 'regional', 'Addr A2', 'Mgr', 3, 20, '', 'active', 'JP', 'Asia/Tokyo', 'Osaka', '530-0001', 'West');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000007', true);
select public.create_international_warehouse('WHB-1', 'Warehouse B1', 'NY', 'main', 'Addr B1', 'Mgr', 4, 30, '', 'active', 'US', 'America/New_York', 'New York', '10001', 'North');
reset role;

-- Seed Company A members (2 non-owner Admins, 1 Manager, 1 Staff, 1 Viewer)
insert into public.memberships (user_id, company_id, role_code, is_owner)
select v.uid, c.id, v.role_code, false
from public.companies c
cross join (values
  ('10000000-0000-4000-8000-000000000002'::uuid, 'ADMIN'),
  ('10000000-0000-4000-8000-000000000003'::uuid, 'ADMIN'),
  ('10000000-0000-4000-8000-000000000004'::uuid, 'WAREHOUSE_MANAGER'),
  ('10000000-0000-4000-8000-000000000005'::uuid, 'WAREHOUSE_STAFF'),
  ('10000000-0000-4000-8000-000000000006'::uuid, 'VIEWER')
) as v(uid, role_code)
where c.slug = 'sec-company-a';

insert into public.user_warehouses (company_id, user_id, warehouse_id)
select w.company_id, v.uid, w.id
from public.warehouses w
cross join (values
  ('10000000-0000-4000-8000-000000000004'::uuid),
  ('10000000-0000-4000-8000-000000000005'::uuid),
  ('10000000-0000-4000-8000-000000000006'::uuid)
) as v(uid)
where w.code = 'WHA-1';

-- 3. Cross-Tenant Isolation (Company A Owner vs Company B resources)
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is(
  (select count(*)::integer from public.list_company_members_with_membership() where email = 'sec-owner-b@example.test'),
  0,
  'Company A admin cannot list Company B members'
);
select throws_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000007', 'VIEWER', 'inactive', '{}')$$,
  'P0002',
  'member not found',
  'Company A admin cannot update Company B member'
);
select throws_ok(
  $$select public.transfer_company_ownership('10000000-0000-4000-8000-000000000007')$$,
  '22023',
  'target must be an active admin in your company',
  'Company A owner cannot transfer ownership to Company B user'
);
select throws_ok(
  $$select public.create_company_invitation('cross@example.test', 'WAREHOUSE_STAFF', array[(select id from public.warehouses where code = 'WHB-1')])$$,
  '23503',
  null,
  'Company A admin cannot invite user scoped to Company B warehouse'
);
select throws_ok(
  $$select public.delete_company_warehouse('00000000-0000-4000-8000-000000000099', true)$$,
  'P0002',
  null,
  'Company A admin cannot delete unknown/foreign warehouse'
);
select is(
  (select count(*)::integer from public.warehouses where code = 'WHB-1'),
  0,
  'Company A RLS hides Company B warehouses'
);
reset role;

-- 4. Privilege Escalation Prevention (VIEWER, STAFF, MANAGER)
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000006', true);
select throws_ok(
  $$select public.create_company_invitation('esc@example.test', 'ADMIN', '{}')$$,
  '42501',
  'admin permission required',
  'VIEWER cannot create invitations'
);
select throws_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000006', 'ADMIN', 'active', '{}')$$,
  '42501',
  'admin permission required',
  'VIEWER cannot self-escalate to ADMIN'
);
select throws_ok(
  $$select public.remove_company_member('10000000-0000-4000-8000-000000000005', (select membership_id from public.memberships where user_id = '10000000-0000-4000-8000-000000000005'), gen_random_uuid())$$,
  '42501',
  'member_remove_forbidden',
  'VIEWER cannot remove members'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
select throws_ok(
  $$select public.create_international_warehouse('ESC-1', 'Esc', 'R', 'main', '', '', 0, 0, '', 'active', 'JP', 'Asia/Tokyo', 'Tokyo', '', '')$$,
  '42501',
  'admin permission required',
  'WAREHOUSE_STAFF cannot create warehouses'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
select throws_ok(
  $$select public.create_company_invitation('mgr-esc@example.test', 'VIEWER', array[(select id from public.warehouses where code = 'WHA-1')])$$,
  '42501',
  'admin permission required',
  'WAREHOUSE_MANAGER cannot create invitations'
);
select throws_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000005', 'ADMIN', 'active', '{}')$$,
  '42501',
  'admin permission required',
  'WAREHOUSE_MANAGER cannot promote Staff to ADMIN'
);
reset role;

select is(has_table_privilege('authenticated', 'public.user_warehouses', 'INSERT'), false, 'authenticated cannot insert user_warehouses directly');
select is(has_table_privilege('authenticated', 'public.warehouses', 'DELETE'), false, 'authenticated cannot delete warehouses directly');

-- 5. Owner & Peer-Admin & Last-Admin Invariants
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000001', 'VIEWER', 'active', array[(select id from public.warehouses where code = 'WHA-1')])$$,
  '23514',
  'transfer ownership before changing the owner',
  'non-owner Admin cannot demote Owner'
);
select throws_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000003', 'VIEWER', 'active', array[(select id from public.warehouses where code = 'WHA-1')])$$,
  '42501',
  'owner permission required to change another admin',
  'non-owner Admin cannot demote another Admin'
);
select throws_ok(
  $$select public.remove_company_member('10000000-0000-4000-8000-000000000003', (select membership_id from public.memberships where user_id = '10000000-0000-4000-8000-000000000003'), gen_random_uuid())$$,
  '42501',
  'member_remove_forbidden',
  'non-owner Admin cannot remove another Admin'
);
select throws_ok(
  $$select public.transfer_company_ownership('10000000-0000-4000-8000-000000000003')$$,
  '42501',
  'owner permission required',
  'non-owner Admin cannot transfer ownership'
);
-- Locked rule #1: non-owner Admin CAN still promote Staff to Admin
select lives_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000005', 'ADMIN', 'active', '{}')$$,
  'non-owner Admin can promote Staff to ADMIN per current governance rule'
);
reset role;

-- Restore Staff role via Owner so we test deactivation/reactivation and last-admin checks
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.update_company_member('10000000-0000-4000-8000-000000000005', 'WAREHOUSE_STAFF', 'active', array[(select id from public.warehouses where code = 'WHA-1')])$$,
  'Owner can demote Admin back to Staff with warehouse scope'
);
select throws_ok(
  $$select public.transfer_company_ownership('10000000-0000-4000-8000-000000000005')$$,
  '22023',
  'target must be an active admin in your company',
  'Owner cannot transfer ownership to non-Admin Staff'
);
select lives_ok(
  $$select public.transfer_company_ownership('10000000-0000-4000-8000-000000000002')$$,
  'Owner can transfer ownership to active Admin in same company'
);
reset role;

-- Transfer ownership back to Owner A for remaining tests
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select public.transfer_company_ownership('10000000-0000-4000-8000-000000000001');
reset role;

-- 6. Deactivate -> Reload -> Reactivate (Preserve warehouses + Immediate RLS denial)
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select public.update_company_member('10000000-0000-4000-8000-000000000005', 'WAREHOUSE_STAFF', 'inactive', array[(select id from public.warehouses where code = 'WHA-1')]);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
select is((select public.current_company_id()), null, 'deactivated member has null current_company_id');
select is((select count(*)::integer from public.companies), 0, 'deactivated member sees 0 companies via RLS');
select is((select count(*)::integer from public.warehouses), 0, 'deactivated member sees 0 warehouses via RLS');
reset role;

select is(
  (select count(*)::integer from public.user_warehouses where user_id = '10000000-0000-4000-8000-000000000005'),
  1,
  'deactivation preserves user_warehouses assignments for reactivation'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select public.update_company_member('10000000-0000-4000-8000-000000000005', 'WAREHOUSE_STAFF', 'active', array[(select id from public.warehouses where code = 'WHA-1')]);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
select is((select count(*)::integer from public.warehouses), 1, 'reactivated member regains scoped warehouse visibility');
reset role;

-- 7. Invitation Security (duplicate member, wrong email, replay, dedup warehouse_ids, revoke prior)
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok(
  $$select public.create_company_invitation('sec-staff-a@example.test', 'WAREHOUSE_STAFF', array[(select id from public.warehouses where code = 'WHA-1')])$$,
  '23505',
  'member already belongs to this company',
  'cannot invite an email that already belongs to the company'
);
select throws_ok(
  $$select public.create_company_invitation('sec-invitee@example.test', 'WAREHOUSE_STAFF', '{}')$$,
  '22023',
  'at least one active warehouse is required',
  'non-admin invitation requires at least one active warehouse'
);
-- Create first invite, then create second invite with duplicate warehouse_id to verify prior invite revocation + dedup
create temporary table _sec_tokens (label text, token text);
insert into _sec_tokens (label, token)
select 'first', invitation_token
from public.create_company_invitation('sec-invitee@example.test', 'WAREHOUSE_STAFF', array[(select id from public.warehouses where code = 'WHA-1')]);

insert into _sec_tokens (label, token)
select 'second', invitation_token
from public.create_company_invitation(
  'sec-invitee@example.test',
  'WAREHOUSE_STAFF',
  array[(select id from public.warehouses where code = 'WHA-1'), (select id from public.warehouses where code = 'WHA-1')]
);
reset role;

-- Wrong signed-in account cannot accept invitation
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000009', true);
select throws_ok(
  $$select public.accept_invitation((select token from _sec_tokens where label = 'second'))$$,
  '42501',
  'invitation email does not match the signed-in account',
  'wrong email cannot accept invitation'
);
reset role;

-- Revoked first token cannot be accepted
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000008', true);
select throws_ok(
  $$select public.accept_invitation((select token from _sec_tokens where label = 'first'))$$,
  '22023',
  'invitation is invalid or expired',
  'revoked prior invitation token is rejected'
);
-- Valid second token succeeds even though duplicate warehouse_ids were passed
select lives_ok(
  $$select public.accept_invitation((select token from _sec_tokens where label = 'second'))$$,
  'valid invitation with deduplicated warehouse_ids succeeds'
);
-- Replaying accepted token is rejected
select throws_ok(
  $$select public.accept_invitation((select token from _sec_tokens where label = 'second'))$$,
  '22023',
  'invitation is invalid or expired',
  'replaying an already accepted invitation token is rejected'
);
reset role;

select is(
  (select count(*)::integer from public.user_warehouses where user_id = '10000000-0000-4000-8000-000000000008'),
  1,
  'accepted invitation inserts deduplicated user_warehouses row'
);

select * from finish();
rollback;
