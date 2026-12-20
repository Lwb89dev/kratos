const encoder = new TextEncoder();

export function timingSafeEqualStr(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.get('Authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function isServiceOrCronCaller(req: Request): boolean {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET')?.trim() ?? '';

  const bearer = getBearerToken(req);
  if (bearer) {
    if (serviceKey.length >= 32 && timingSafeEqualStr(bearer, serviceKey)) return true;
    if (cronSecret.length >= 32 && timingSafeEqualStr(bearer, cronSecret)) return true;
  }

  const cronHeader = req.headers.get('x-cron-secret')?.trim() ?? '';
  if (cronHeader.length > 0 && cronSecret.length >= 32 && timingSafeEqualStr(cronHeader, cronSecret)) return true;

  return false;
}

export function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
