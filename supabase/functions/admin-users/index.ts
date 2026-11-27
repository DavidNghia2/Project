import { createClient } from 'npm:@supabase/supabase-js@2';

function resolveAppOrigin(): string {
  const raw = (Deno.env.get('APP_URL') ?? 'http://localhost:5173').trim();
  if (!raw || /[\r\n]/.test(raw)) return 'http://localhost:5173';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // Fall back to local dev origin when APP_URL is malformed.
  }
  return 'http://localhost:5173';
}

const appOrigin = resolveAppOrigin();
const corsHeaders = {
  'Access-Control-Allow-Origin': appOrigin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type InvitePayload = {
  action: 'invite';
  email: string;
  roleCode: string;
  warehouseIds?: string[];
};
type UpdatePayload = {
  action: 'update';
  userId: string;
  roleCode: string;
  status: 'active' | 'inactive';
  warehouseIds?: string[];
};
type TransferPayload = { action: 'transfer-owner'; userId: string };
type RemovePayload = { action: 'remove-member'; userId: string; membershipId: string; requestId: string };
type RequestPayload = InvitePayload | UpdatePayload | TransferPayload | RemovePayload;

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const basicEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const allowedRoles = new Set(['ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'VIEWER']);
const allowedStatuses = new Set(['active', 'inactive']);

const allowedDomainErrorMessages = new Set([
  'member_remove_forbidden',
  'member_remove_changed',
  'active membership required',
  'admin permission required',
  'owner permission required',
  'owner permission required to change another admin',
  'transfer ownership before changing the owner',
  'at least one active admin is required',
  'company must keep at least one active admin',
  'at least one warehouse is required for non-admin roles',
  'at least one active warehouse is required',
  'valid invite email required',
  'invitation expiry must be between 1 and 720 hours',
  'valid role required',
  'invalid membership values',
  'member already belongs to this company',
  'too many pending invitations',
  'invalid role',
  'invalid membership status',
  'member not found',
  'target member not found',
  'target must be an active admin in your company',
  'warehouse must belong to the current company',
  'one or more warehouses do not belong to your company',
]);

function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function isValidUuidList(value: unknown): value is string[] {
  if (value === undefined) return true;
  return Array.isArray(value) && value.every((id) => typeof id === 'string' && uuidPattern.test(id));
}

async function sendInvitationEmail(recipient: string, invitationUrl: string): Promise<boolean> {
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const sender = Deno.env.get('INVITATION_FROM_EMAIL');
  if (!resendApiKey || !sender) return false;

  const safeHref = escapeHtmlAttribute(invitationUrl);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: sender,
      to: [recipient],
      subject: 'Lời mời tham gia Smart Inventory',
      html: `<p>Bạn được mời tham gia công ty trên Smart Inventory.</p><p><a href="${safeHref}">Chấp nhận lời mời</a></p>`,
    }),
  });
  return response.ok;
}

function mapRpcError(error: { code?: string; message?: string }): { status: number; message: string } {
  const normalized = (error.message ?? '').trim().toLowerCase();
  const safeMessage = allowedDomainErrorMessages.has(normalized)
    ? (error.message ?? 'Request could not be completed.').trim()
    : 'Request could not be completed.';

  if (error.code === '42501' || normalized === 'member_remove_forbidden') {
    return { status: 403, message: safeMessage };
  }
  if (error.code === '23505' || normalized === 'member_remove_changed') {
    return { status: 409, message: safeMessage };
  }
  if (error.code === '28000') {
    return { status: 401, message: 'Unauthorized' };
  }
  return { status: 400, message: safeMessage };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
  }

  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ') || authorization.length <= 7) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authorization } } }
  );
  const payload = (await request.json().catch(() => null)) as RequestPayload | null;
  if (!payload || typeof payload !== 'object' || !('action' in payload)) {
    return Response.json({ error: 'Action is required.' }, { status: 400, headers: corsHeaders });
  }

  switch (payload.action) {
    case 'remove-member': {
      if (
        [payload.userId, payload.membershipId, payload.requestId].some(
          (value) => typeof value !== 'string' || !uuidPattern.test(value)
        )
      ) {
        return Response.json({ error: 'member_remove_changed' }, { status: 400, headers: corsHeaders });
      }
      const { error } = await supabase.rpc('remove_company_member', {
        target_user_id: payload.userId,
        target_membership_id: payload.membershipId,
        request_id: payload.requestId,
      });
      if (error) {
        const mapped = mapRpcError(error);
        const status = mapped.message === 'member_remove_forbidden' ? 403 : mapped.status === 403 ? 403 : 409;
        return Response.json({ error: mapped.message }, { status, headers: corsHeaders });
      }
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    case 'update': {
      if (
        typeof payload.userId !== 'string' ||
        !uuidPattern.test(payload.userId) ||
        typeof payload.roleCode !== 'string' ||
        !allowedRoles.has(payload.roleCode) ||
        typeof payload.status !== 'string' ||
        !allowedStatuses.has(payload.status) ||
        !isValidUuidList(payload.warehouseIds)
      ) {
        return Response.json({ error: 'Invalid fields for member update.' }, { status: 400, headers: corsHeaders });
      }
      const { error } = await supabase.rpc('update_company_member', {
        target_user_id: payload.userId,
        next_role_code: payload.roleCode,
        next_status: payload.status,
        warehouse_ids: payload.warehouseIds ?? [],
      });
      if (error) {
        const mapped = mapRpcError(error);
        return Response.json({ error: mapped.message }, { status: mapped.status, headers: corsHeaders });
      }
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    case 'transfer-owner': {
      if (typeof payload.userId !== 'string' || !uuidPattern.test(payload.userId)) {
        return Response.json({ error: 'Valid target userId is required.' }, { status: 400, headers: corsHeaders });
      }
      const { error } = await supabase.rpc('transfer_company_ownership', { target_user_id: payload.userId });
      if (error) {
        const mapped = mapRpcError(error);
        return Response.json({ error: mapped.message }, { status: mapped.status, headers: corsHeaders });
      }
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    case 'invite': {
      const normalizedEmail = typeof payload.email === 'string' ? payload.email.trim() : '';
      if (
        !basicEmailPattern.test(normalizedEmail) ||
        typeof payload.roleCode !== 'string' ||
        !allowedRoles.has(payload.roleCode) ||
        !isValidUuidList(payload.warehouseIds)
      ) {
        return Response.json({ error: 'Valid invite email required.' }, { status: 400, headers: corsHeaders });
      }
      const { data, error } = await supabase.rpc('create_company_invitation', {
        invitee_email: normalizedEmail,
        invited_role: payload.roleCode,
        warehouse_ids: payload.warehouseIds ?? [],
      });
      if (error) {
        const mapped = mapRpcError(error);
        return Response.json({ error: mapped.message }, { status: mapped.status, headers: corsHeaders });
      }

      const invitation = Array.isArray(data) ? data[0] : data;
      const invitationUrl = `${appOrigin}/accept-invitation?token=${encodeURIComponent(invitation.invitation_token)}`;
      const emailSent = await sendInvitationEmail(normalizedEmail, invitationUrl);
      return Response.json({ invitationId: invitation.invitation_id, emailSent, invitationUrl }, { headers: corsHeaders });
    }

    default:
      return Response.json({ error: 'Unsupported action.' }, { status: 400, headers: corsHeaders });
  }
});
