import { payEnabled, json } from '../../../lib/dodo.js';

// The buy button only shows when payments are switched on (key and product set).
export async function onRequestGet({ env }) {
  return json({ enabled: payEnabled(env), price: env.TOKEN_PRICE || '₹1000' });
}
