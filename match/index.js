// I Hate Dating matchmaker. One Durable Object holds every open WebSocket, pairs each
// person with the waiting stranger who disagrees with them the most, and relays chat
// messages between the pair. Chat messages pass through memory only: they are never
// written to storage or logged. The only thing stored is paid match tokens: a random pass
// code, how many tokens it has left, and which Dodo payment IDs were credited to it.
//
// Sockets use the hibernation API, so the object can be evicted while sockets stay
// open. All state that matters lives on each socket (serializeAttachment) and sockets
// are tagged with their id, so the object rebuilds everything from getWebSockets().
import { DurableObject } from 'cloudflare:workers';

const DECK_VERSION = '3';
const DECK_SIZE = 42;      // cards in the pool; each person sees 10 of them
const OLD_SIZES = { 1: 18, 2: 30 }; // pages still open on an older deck: same cards first
const MAX_SHOWN = 12;
const MAX_MSG = 300;          // characters per chat message
const BUCKET = 5;             // burst of messages allowed
const REFILL_MS = 1000;       // one more message per second after the burst
const MAX_SOCKETS = 5000;
const REPORTS_TO_KICK = 3;
const AVOID_CAP = 40;         // people you reported or swiped left on
const RECENT_CAP = 3;         // last people you skipped, so "next" finds someone new
const RECENT_MS = 90 * 1000;  // ...for this long, so quiet hours don't leave two people stuck
const WANT_ODDS = 0.7;        // a free token picks its gender this often, when one is waiting
const REFUND_MS = 30 * 1000;  // a paid token comes back if the other person leaves this fast
const MAX_QTY = 100;          // tokens one payment can credit
const TICK_MS = 1500;         // while people wait, pair the best opposites this often
const POOL_CAP = 400;         // longest-waiting people looked at per tick
// How strong an opposite you need, by how long you've waited: [waited under ms, share of
// shared cards you must disagree on]. After the last step anyone will do.
const BAR = [[3000, 0.75], [6000, 0.5], [10000, 0.25]];
const MIN_SHARED = 3;         // a "strong" match needs at least this many cards in common

export class Matchmaker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.buckets = new Map(); // rate limits, fine to lose on eviction
    this.typingAt = new Map();
    // Keepalive pings are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS passes (pass TEXT PRIMARY KEY, remaining INTEGER NOT NULL, created INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS payments (payment_id TEXT PRIMARY KEY, pass TEXT NOT NULL, qty INTEGER NOT NULL, at INTEGER NOT NULL)');
  }

  async fetch(request) {
    // Token routes are only reachable through the binding from our Pages Functions:
    // the public /ws function forwards WebSocket upgrades and nothing else.
    if (request.headers.get('Upgrade') !== 'websocket') return this.tokenRoute(request);
    const url = new URL(request.url);
    let answers = url.searchParams.get('a') || '';
    const v = url.searchParams.get('v');
    if (OLD_SIZES[v] && answers.length === OLD_SIZES[v]) answers = answers.padEnd(DECK_SIZE, '-');
    if (!(v === DECK_VERSION || OLD_SIZES[v]) || answers.length !== DECK_SIZE || !/^[LHS-]+$/.test(answers)
      || answers.replace(/-/g, '').length > (v === '1' ? 18 : MAX_SHOWN)) {
      return new Response(`Old or broken deck, reload the page (v=${url.searchParams.get('v')} len=${answers.length} build=3)`, { status: 400 });
    }
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response('Full, try again in a minute', { status: 503 });

    const { 0: client, 1: server } = new WebSocketPair();
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    this.ctx.acceptWebSocket(server, [id]);
    server.serializeAttachment({
      id, nick: cleanNick(url.searchParams.get('n')), a: answers,
      s: 'idle', p: null, since: 0, last: null, avoid: [], recent: [], liked: [], reports: [], g: '', w: '',
      pass: '', paid: false, spentAt: 0,
    });
    send(server, { t: 'hi', id, online: this.online() });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment();
    if (!me || !m || typeof m.t !== 'string') return;

    switch (m.t) {
      case 'find':
      case 'next': {
        if (me.s === 'chat') this.endChat(ws, me, 'skipped');
        if (me.s !== 'wait') me.since = Date.now(); // a repeat "find" keeps your place
        me.s = 'wait';
        ws.serializeAttachment(me);
        this.tryMatch(ws, me);
        await this.keepTicking();
        break;
      }
      case 'pref': {
        // Your own gender and the gender you want. Both optional and self-declared; the
        // other person is never sent yours. With a paid pass that still has tokens left and
        // paid !== false, the wanted gender is strict and a token is spent on the match.
        me.g = m.g === 'm' || m.g === 'f' ? m.g : '';
        me.w = m.w === 'm' || m.w === 'f' ? m.w : '';
        if (typeof m.pass === 'string' && m.pass.length <= 64) me.pass = this.remaining(m.pass) === null ? '' : m.pass;
        const left = me.pass ? this.remaining(me.pass) : 0;
        me.paid = Boolean(me.w && left > 0 && m.paid !== false);
        ws.serializeAttachment(me);
        if (me.pass) send(ws, { t: 'tokens', left });
        if (me.s === 'wait') { this.tryMatch(ws, me); await this.keepTicking(); }
        break;
      }
      case 'cancel': {
        if (me.s === 'wait') { me.s = 'idle'; ws.serializeAttachment(me); }
        break;
      }
      case 'msg': {
        if (me.s !== 'chat') return;
        if (!this.allow(me.id)) return send(ws, { t: 'slow' });
        const text = cleanText(m.x);
        if (!text) return;
        const other = this.socket(me.p);
        if (!other) return this.partnerGone(ws, me);
        send(other, { t: 'msg', x: text });
        break;
      }
      case 'typing': {
        if (me.s !== 'chat') return;
        const now = Date.now();
        if (now - (this.typingAt.get(me.id) || 0) < 2500) return;
        this.typingAt.set(me.id, now);
        const other = this.socket(me.p);
        if (other) send(other, { t: 'typing' });
        break;
      }
      case 'report': {
        // Report also blocks: neither of you is matched with the other again.
        const target = me.s === 'chat' ? me.p : me.last;
        if (!target) return;
        if (me.s === 'chat') this.endChat(ws, me, 'left');
        push(me.avoid, target, AVOID_CAP);
        ws.serializeAttachment(me);
        const other = this.socket(target);
        if (other) {
          const them = other.deserializeAttachment();
          push(them.avoid, me.id, AVOID_CAP);
          if (!them.reports.includes(me.id)) them.reports.push(me.id);
          other.serializeAttachment(them);
          if (them.reports.length >= REPORTS_TO_KICK) {
            send(other, { t: 'kicked' });
            this.drop(other, them);
            try { other.close(4003, 'Reported'); } catch {}
          }
        }
        send(ws, { t: 'reported' });
        break;
      }
      case 'rate': {
        // Swipe on the person you just talked to. Left blocks them, right is a quiet like,
        // and two rights tell both of you it was mutual.
        if (!me.last || m.id !== me.last || (m.v !== 1 && m.v !== -1)) return;
        if (m.v === -1) {
          push(me.avoid, me.last, AVOID_CAP);
          ws.serializeAttachment(me);
          return;
        }
        push(me.liked, me.last, AVOID_CAP);
        ws.serializeAttachment(me);
        const other = this.socket(me.last);
        if (!other) return;
        const them = other.deserializeAttachment();
        if (them.liked.includes(me.id)) {
          send(ws, { t: 'mutual', nick: them.nick });
          send(other, { t: 'mutual', nick: me.nick });
        }
        break;
      }
    }
  }

  async webSocketClose(ws) {
    this.drop(ws, ws.deserializeAttachment());
    try { ws.close(1000, 'Bye'); } catch {}
  }

  async webSocketError(ws) {
    this.drop(ws, ws.deserializeAttachment());
  }

  // ---------- helpers ----------

  online() {
    return this.ctx.getWebSockets().length;
  }

  socket(id) {
    if (!id) return null;
    return this.ctx.getWebSockets(id)[0] || null;
  }

  allow(id) {
    const now = Date.now();
    const b = this.buckets.get(id) || { tokens: BUCKET, at: now };
    b.tokens = Math.min(BUCKET, b.tokens + (now - b.at) / REFILL_MS);
    b.at = now;
    if (b.tokens < 1) { this.buckets.set(id, b); return false; }
    b.tokens -= 1;
    this.buckets.set(id, b);
    if (this.buckets.size > 10000) this.buckets.clear();
    return true;
  }

  // Ends my chat and tells the other person why.
  endChat(ws, me, why) {
    const other = this.socket(me.p);
    if (other) {
      const them = other.deserializeAttachment();
      if (them && them.p === me.id) {
        them.s = 'idle';
        them.p = null;
        them.last = me.id;
        addRecent(them, me.id);
        this.refundIfQuick(other, them); // I left fast: they get their paid token back
        other.serializeAttachment(them);
        send(other, { t: 'left', why });
      }
    }
    me.spentAt = 0; // I ended it myself: no refund for me
    if (me.p) {
      me.last = me.p;
      addRecent(me, me.p);
    }
    me.s = 'idle';
    me.p = null;
    ws.serializeAttachment(me);
  }

  partnerGone(ws, me) {
    this.refundIfQuick(ws, me);
    me.last = me.p;
    me.s = 'idle';
    me.p = null;
    ws.serializeAttachment(me);
    send(ws, { t: 'left', why: 'left' });
  }

  drop(ws, me) {
    if (!me) return;
    if (me.s === 'chat') this.endChat(ws, me, 'left');
    me.s = 'gone';
    try { ws.serializeAttachment(me); } catch {}
    this.buckets.delete(me.id);
    this.typingAt.delete(me.id);
  }

  // Can these two be paired at all? Leaves out people either of you reported, swiped
  // left on or just skipped. Gender wishes: a paid token always skips the wrong gender
  // (the holder can switch that off and keep the token); a free one skips it 7 in 10.
  allowed(me, them) {
    if (me.avoid.includes(them.id) || isRecent(me, them.id)) return false;
    if (them.avoid.includes(me.id) || isRecent(them, me.id)) return false;
    if (them.w && them.w !== me.g && (them.paid || Math.random() < WANT_ODDS)) return false;
    if (me.w && me.w !== them.g && (me.paid || Math.random() < WANT_ODDS)) return false;
    return true;
  }

  // Score a possible pair, or null if it isn't opposite enough yet for either person.
  // The bar starts high and drops the longer each of you has waited (BAR above).
  rate(a, b, now) {
    const { clash, shared } = compare(a.a, b.a);
    const ratio = shared ? clash / shared : 0;
    for (const x of [a, b]) {
      const need = needFor(now - (x.since || now));
      if (need && (shared < MIN_SHARED || ratio < need)) return null;
    }
    return clash * 1000 - (shared - clash) * 10;
  }

  // On "find": match right away only if a strong enough opposite is already waiting.
  // Otherwise the tick below keeps looking and lowers the bar as time passes.
  tryMatch(ws, me) {
    const now = Date.now();
    let best = null;
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      const them = other.deserializeAttachment();
      if (!them || them.s !== 'wait' || them.id === me.id || !this.allowed(me, them)) continue;
      const score = this.rate(me, them, now);
      if (score === null) continue;
      if (!best || score > best.score || (score === best.score && them.since < best.them.since)) best = { other, them, score };
    }
    if (!best) return send(ws, { t: 'wait', online: this.online() });
    this.pair(ws, me, best.other, best.them);
  }

  // Every TICK_MS while two or more people wait: look at everyone waiting together and
  // pair the strongest opposites first.
  async keepTicking() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
  }

  async alarm() {
    const now = Date.now();
    const pool = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.s === 'wait') pool.push({ ws, att });
    }
    if (pool.length < 2) return;
    pool.sort((x, y) => x.att.since - y.att.since);
    const look = pool.slice(0, POOL_CAP);
    const pairs = [];
    for (let i = 0; i < look.length; i++) {
      for (let j = i + 1; j < look.length; j++) {
        const a = look[i].att, b = look[j].att;
        if (!this.allowed(a, b)) continue;
        const score = this.rate(a, b, now);
        if (score !== null) pairs.push({ i, j, score });
      }
    }
    pairs.sort((p, q) => q.score - p.score || look[p.i].att.since - look[q.i].att.since);
    const used = new Set();
    for (const { i, j } of pairs) {
      if (used.has(i) || used.has(j)) continue;
      used.add(i); used.add(j);
      this.pair(look[i].ws, look[i].att, look[j].ws, look[j].att);
    }
    // Keep ticking while there's someone left to pair, unless nothing worked and every
    // bar is already at "anyone" (then only a new arrival can change things).
    const left = pool.length - used.size;
    const stillLowering = pool.some((x) => x.att.s === 'wait' && needFor(now - x.att.since) > 0);
    if (left >= 2 && (pairs.length || stillLowering)) await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
  }

  pair(ws, me, other, them) {
    me.s = 'chat'; me.p = them.id;
    them.s = 'chat'; them.p = me.id;
    // Spend tokens before anyone hears about the match. tok tells only the holder.
    const mine = this.useToken(me, them);
    const theirs = this.useToken(them, me);
    ws.serializeAttachment(me);
    other.serializeAttachment(them);
    const online = this.online();
    send(ws, { t: 'match', id: them.id, nick: them.nick, a: them.a, online, ...mine });
    send(other, { t: 'match', id: me.id, nick: me.nick, a: me.a, online, ...theirs });
  }

  // ---------- paid match tokens ----------

  remaining(pass) {
    const row = this.sql.exec('SELECT remaining FROM passes WHERE pass = ?', pass).toArray()[0];
    return row ? row.remaining : null;
  }

  // x just got matched with y. Paid: spend one token if y is the gender x asked for (the
  // strict matching above makes that the only way a paid holder gets matched). Free: say
  // so when it landed, so the browser can mark its one free token as used.
  useToken(x, y) {
    x.spentAt = 0;
    if (!x.w || y.g !== x.w) return {};
    if (!x.paid) return { tok: 'free' };
    this.sql.exec('UPDATE passes SET remaining = remaining - 1 WHERE pass = ? AND remaining > 0', x.pass);
    const left = this.remaining(x.pass) || 0;
    x.spentAt = Date.now();
    if (!left) x.paid = false;
    return { tok: 'paid', left };
  }

  // The other person left within REFUND_MS of a paid match: give the token back.
  refundIfQuick(ws, att) {
    if (!att.spentAt || Date.now() - att.spentAt > REFUND_MS || !att.pass) { att.spentAt = 0; return; }
    att.spentAt = 0;
    this.sql.exec('UPDATE passes SET remaining = remaining + 1 WHERE pass = ?', att.pass);
    const left = this.remaining(att.pass) || 0;
    if (att.w && left > 0) att.paid = true;
    send(ws, { t: 'refund', left });
  }

  // POST /credit {payment_id, qty, pass?} after a Pages Function has checked the payment
  // with Dodo. Each payment credits once; a repeat returns the pass it went to.
  // POST /balance {pass} -> {remaining}.
  async tokenRoute(request) {
    const path = new URL(request.url).pathname;
    if (request.method !== 'POST') return new Response('Not here', { status: 404 });
    let body;
    try { body = await request.json(); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
    if (path === '/balance') {
      const left = typeof body.pass === 'string' ? this.remaining(body.pass) : null;
      return Response.json({ remaining: left ?? 0, known: left !== null });
    }
    if (path !== '/credit') return new Response('Not here', { status: 404 });
    const id = String(body.payment_id || '');
    const qty = Math.min(MAX_QTY, Math.max(1, Math.floor(Number(body.qty) || 1)));
    if (!/^pay_[A-Za-z0-9]{6,60}$/.test(id)) return Response.json({ error: 'bad payment id' }, { status: 400 });
    const done = this.sql.exec('SELECT pass FROM payments WHERE payment_id = ?', id).toArray()[0];
    if (done) return Response.json({ pass: done.pass, remaining: this.remaining(done.pass) ?? 0, already: true });
    let pass = typeof body.pass === 'string' && this.remaining(body.pass) !== null ? body.pass : '';
    const now = Date.now();
    if (!pass) {
      pass = newPass();
      this.sql.exec('INSERT INTO passes (pass, remaining, created) VALUES (?, 0, ?)', pass, now);
    }
    this.sql.exec('UPDATE passes SET remaining = remaining + ? WHERE pass = ?', qty, pass);
    this.sql.exec('INSERT INTO payments (payment_id, pass, qty, at) VALUES (?, ?, ?, ?)', id, pass, qty, now);
    return Response.json({ pass, remaining: this.remaining(pass), already: false });
  }
}

function newPass() {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return 'ps_' + btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function needFor(waited) {
  for (const [ms, ratio] of BAR) if (waited < ms) return ratio;
  return 0;
}

function compare(a, b) {
  let clash = 0, shared = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 'S' || b[i] === 'S' || a[i] === '-' || b[i] === '-') continue;
    shared++;
    if (a[i] !== b[i]) clash++;
  }
  return { clash, shared };
}

// Recently skipped people, as [id, time] pairs, kept out of your matches for RECENT_MS.
function addRecent(att, id) {
  const now = Date.now();
  att.recent = att.recent.filter(([rid, at]) => rid !== id && now - at < RECENT_MS);
  att.recent.push([id, now]);
  while (att.recent.length > RECENT_CAP) att.recent.shift();
}
function isRecent(att, id) {
  const now = Date.now();
  return att.recent.some(([rid, at]) => rid === id && now - at < RECENT_MS);
}

function push(list, id, cap) {
  if (!list.includes(id)) list.push(id);
  while (list.length > cap) list.shift();
}

function send(ws, obj) {
  try { ws.send(JSON.stringify(obj)); } catch {}
}

function cleanNick(n) {
  const s = String(n || '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  return s || 'Mystery Samosa';
}

// Plain text only, one size cap, and links blocked so the chat can't be used to spam.
function cleanText(x) {
  let s = String(x ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!s) return '';
  if (s.length > MAX_MSG) s = s.slice(0, MAX_MSG);
  return s.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removed]');
}

export default {
  async fetch() {
    return new Response('Not here. Try https://ihatedating.pages.dev', { status: 404 });
  },
};
