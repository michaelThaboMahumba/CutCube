export function corsHeaders(req?: Request): HeadersInit {
  const origin = req?.headers.get('origin');
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function json(body: unknown, status = 200, req?: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(req) },
  });
}

export function isPreflight(req: Request): boolean {
  return req.method === 'OPTIONS';
}

export function errorResponse(
  message: string,
  status: number,
  req?: Request,
  extra?: Record<string, unknown>,
): Response {
  return json({ error: message, ...extra }, status, req);
}
