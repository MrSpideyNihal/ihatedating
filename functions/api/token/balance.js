import { sameSite, matchmaker, json } from '../../../lib/dodo.js';

export async function onRequestPost({ request, env }) {
  if (!sameSite(request)) return json({ error: 'Forbidden' }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (typeof body.pass !== 'string' || body.pass.length > 64) return json({ remaining: 0, known: false });
  return json(await matchmaker(env, '/balance', { pass: body.pass }));
}
