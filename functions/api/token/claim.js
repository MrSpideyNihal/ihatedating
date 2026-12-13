import { payEnabled, sameSite, dodo, matchmaker, json } from '../../../lib/dodo.js';

// Turn a Dodo payment into tokens. Never trusts the status in the return URL: asks Dodo,
// and needs a succeeded payment for our product. Each payment credits once; claiming it
// again returns the same pass (that is also how "restore with payment ID" works).
export async function onRequestPost({ request, env }) {
  if (!payEnabled(env)) return json({ error: 'Payments are off' }, 503);
  if (!sameSite(request)) return json({ error: 'Forbidden' }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const id = String(body.payment_id || '').trim();
  if (!/^pay_[A-Za-z0-9]{6,60}$/.test(id)) return json({ error: "That doesn't look like a payment ID" }, 400);

  const r = await dodo(env, `/payments/${id}`);
  if (r.status === 404) return json({ error: 'Payment not found' }, 404);
  if (!r.ok || !r.data) return json({ error: 'Could not check the payment, try again in a minute' }, 502);
  const p = r.data;
  if (p.status !== 'succeeded') return json({ error: 'This payment has not gone through', status: p.status }, 402);
  const qty = (p.product_cart || [])
    .filter((item) => item.product_id === env.DODO_PRODUCT_ID)
    .reduce((n, item) => n + (Number(item.quantity) || 0), 0);
  if (qty < 1) return json({ error: 'This payment is not for a match token' }, 400);

  const pass = typeof body.pass === 'string' ? body.pass.slice(0, 64) : '';
  const out = await matchmaker(env, '/credit', { payment_id: id, qty, pass });
  if (!out.pass) return json({ error: 'Could not add the token, try again' }, 500);
  return json({ pass: out.pass, remaining: out.remaining, already: out.already });
}
