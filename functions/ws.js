// Hands the WebSocket to the single matchmaker object. Only pages on this site may
// connect, so other sites can't embed the chat.
const ALLOWED = /^(https:\/\/([a-z0-9-]+\.)?ihatedating\.pages\.dev|https:\/\/(www\.)?ihatedating\.app|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

export async function onRequest({ request, env }) {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
  const origin = request.headers.get('Origin') || '';
  if (!ALLOWED.test(origin)) return new Response('Forbidden', { status: 403 });
  const stub = env.MATCH.get(env.MATCH.idFromName('global'));
  return stub.fetch(request);
}
