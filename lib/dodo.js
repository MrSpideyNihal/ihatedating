// Dodo Payments helpers for the match-token Pages Functions. The API key and product ID
// are Pages secrets: DODO_API_KEY (dodo_test_... or dodo_live_..., which also picks the
// API host) and DODO_PRODUCT_ID. DODO_API_BASE overrides the host for local testing.
const ALLOWED = /^(https:\/\/([a-z0-9-]+\.)?ihatedating\.pages\.dev|https:\/\/(www\.)?ihatedating\.app|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

export const payEnabled = (env) => Boolean(env.DODO_API_KEY && env.DODO_PRODUCT_ID);

export function sameSite(request) {
  return ALLOWED.test(request.headers.get('Origin') || '');
}

function base(env) {
  if (env.DODO_API_BASE) return env.DODO_API_BASE;
  return env.DODO_API_KEY.startsWith('dodo_live_') ? 'https://live.dodopayments.com' : 'https://test.dodopayments.com';
}

export async function dodo(env, path, init = {}) {
  const res = await fetch(base(env) + path, {
    ...init,
    headers: { Authorization: `Bearer ${env.DODO_API_KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

// Ask the matchmaker Durable Object (internal routes, reachable only through this binding).
export async function matchmaker(env, path, body) {
  const stub = env.MATCH.get(env.MATCH.idFromName('global'));
  const res = await stub.fetch(`https://matchmaker${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return res.json();
}

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
