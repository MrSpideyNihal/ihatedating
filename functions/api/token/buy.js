import { payEnabled, sameSite, dodo, json } from '../../../lib/dodo.js';

// Start a Dodo checkout for one match token. Dodo sends the buyer back to the site with
// ?payment_id=...&status=..., and claim.js checks the payment before crediting anything.
export async function onRequestPost({ request, env }) {
  if (!payEnabled(env)) return json({ error: 'Payments are off' }, 503);
  if (!sameSite(request)) return json({ error: 'Forbidden' }, 403);
  const origin = new URL(request.url).origin;
  const r = await dodo(env, '/checkouts', {
    method: 'POST',
    body: JSON.stringify({
      product_cart: [{ product_id: env.DODO_PRODUCT_ID, quantity: 1 }],
      return_url: `${origin}/?paid=1`,
      metadata: { site: 'ihatedating' },
    }),
  });
  if (!r.ok || !r.data?.checkout_url) return json({ error: 'Could not start checkout, try again in a minute' }, 502);
  return json({ url: r.data.checkout_url });
}
