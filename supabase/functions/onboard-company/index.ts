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

const corsHeaders = {
  'Access-Control-Allow-Origin': resolveAppOrigin(),
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const allowedOnboardingMessages = new Set([
  'authentication required',
  'active profile required',
  'user already belongs to a company',
  'invalid location country',
  'invalid location timezone',
  'invalid company currency',
]);

function safeOnboardingError(error: { code?: string; message?: string }): { status: number; message: string } {
  const rawMessage = (error.message ?? '').trim();
  const normalized = rawMessage.toLowerCase();

  if (error.code === '23505' && normalized.includes('companies_slug_key')) {
    return { status: 409, message: 'company_slug_taken' };
  }
  if (allowedOnboardingMessages.has(normalized)) {
    if (error.code === '28000') return { status: 401, message: rawMessage };
    if (error.code === '42501') return { status: 403, message: rawMessage };
    if (error.code === '23505') return { status: 409, message: rawMessage };
    return { status: 400, message: rawMessage };
  }
  return { status: 400, message: 'Unable to complete company onboarding.' };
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
  const payload = (await request.json().catch(() => null)) as {
    companyName?: string;
    companySlug?: string;
    industryCode?: string;
    country?: string;
    timezone?: string;
    currency?: string;
  } | null;

  const companyName = typeof payload?.companyName === 'string' ? payload.companyName.trim() : '';
  const companySlug = typeof payload?.companySlug === 'string' ? payload.companySlug.trim().toLowerCase() : '';
  if (companyName.length < 2 || companyName.length > 160 || !/^[a-z0-9-]{2,64}$/.test(companySlug)) {
    return Response.json({ error: 'Company name and valid slug are required.' }, { status: 400, headers: corsHeaders });
  }

  const args = {
    company_name: companyName,
    company_slug: companySlug,
    industry_code: typeof payload?.industryCode === 'string' ? payload.industryCode : 'GENERAL',
  };
  const hasLocation = ['country', 'timezone', 'currency'].some((key) => key in (payload ?? {}));
  if (
    hasLocation &&
    [payload?.country, payload?.timezone, payload?.currency].some(
      (value) => typeof value !== 'string' || !value.trim()
    )
  ) {
    return Response.json({ error: 'Country, time zone and currency are required.' }, { status: 400, headers: corsHeaders });
  }
  const { data, error } = hasLocation
    ? await supabase.rpc('onboard_company_international', {
        ...args,
        country: payload?.country,
        timezone_name: payload?.timezone,
        currency: payload?.currency,
      })
    : await supabase.rpc('onboard_company', args);

  if (error) {
    const mapped = safeOnboardingError(error);
    return Response.json({ error: mapped.message }, { status: mapped.status, headers: corsHeaders });
  }
  return Response.json({ companyId: data }, { headers: corsHeaders });
});
