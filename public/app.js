import { DECK, DECK_VERSION, PER_PERSON, DAILY_SHARED } from './deck.js?v=202612140644';
import { SPONSORS, SLOTS, CONTACT_URL } from './sponsors.js?v=202612140644';
import { randomNick, fitsRegion } from './nickname.js?v=202612140644';

const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- state ----------
let nick = store.get('ihd.nick');
if (!nick || !fitsRegion(nick)) nick = randomNick();
let answers = '';            // one letter per pool card: L love, H hate, S skipped, - not shown
let picks = [];             // the pool positions this person swipes, in swipe order
let deckIndex = 0;
let ws = null;
let wantOpen = false;        // false when we closed the socket on purpose
let pingTimer = 0;
let partner = null;          // { id, nick, a }
let lastPartner = null;
let typingTimer = 0;
let refindTimer = 0;         // while waiting, ask again now and then (skips expire)
const bucket = { tokens: 5, at: Date.now() }; // same limit as the server: 5 quick, then 1/s
const GENDER_CARD = -1;      // in picks: the optional "you are…" card at the end of the deck
let gender = store.get('ihd.g');          // 'm', 'f', '' (not saying) or null (never asked)
let want = store.get('ihd.w') || '';      // match token: 'm', 'f' or ''
let followed = store.get('ihd.follow') || '';

function canSend() {
  const now = Date.now();
  bucket.tokens = Math.min(5, bucket.tokens + (now - bucket.at) / 1000);
  bucket.at = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

// Last swipes, kept across deck updates: cards are only ever added at the end, so older
// answers just get padded with "not shown".
const OLD_SIZES = { 2: 30 };
const [savedV, savedA = ''] = (store.get('ihd.answers') || '').split(':');
const savedAnswers = /^[LHS-]+$/.test(savedA) && savedA.length === (savedV === DECK_VERSION ? DECK.length : OLD_SIZES[savedV])
  ? savedA.padEnd(DECK.length, '-') : '';
let inIndia = false;
try { inIndia = /^Asia\/(Kolkata|Calcutta)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch {}

// ---------- screens ----------
const SCREENS = ['intro', 'deck', 'wait', 'chat'];
function show(name) {
  document.body.dataset.screen = name;
  clearInterval(refindTimer);
  if (name === 'wait') refindTimer = setInterval(() => send({ t: 'find' }), 90000);
  for (const s of SCREENS) $(`s-${s}`).hidden = s !== name;
  const chrome = name !== 'chat';
  placeToken(name);
  $('sponsors').hidden = !chrome;
  $('foot').hidden = !chrome;
  window.scrollTo(0, 0);
}

function toast(text, ms = 2600) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- intro ----------
function renderNick() { $('nick').textContent = nick; }
renderNick();
$('reroll').addEventListener('click', () => {
  nick = randomNick();
  store.set('ihd.nick', nick);
  renderNick();
});
store.set('ihd.nick', nick);

$('quick').hidden = !savedAnswers;
$('age').checked = store.get('ihd.18') === '1';
function syncAge() {
  const ok = $('age').checked;
  if (ok) $('age-box').classList.remove('nudge');
  store.set('ihd.18', ok ? '1' : '0');
}
$('age').addEventListener('change', syncAge);
syncAge();

// Start stays tappable; without the 18+ tick it points at the box instead.
function ageOk() {
  if ($('age').checked) return true;
  const box = $('age-box');
  box.classList.remove('nudge');
  void box.offsetWidth; // restart the shake
  box.classList.add('nudge');
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast('Tick the 18+ box first');
  return false;
}

$('start').addEventListener('click', () => { if (ageOk()) startDeck(); });
$('quick').addEventListener('click', () => {
  if (!ageOk()) return;
  answers = savedAnswers;
  findMatch();
});
$('home').addEventListener('click', () => {
  if (document.body.dataset.screen === 'chat' && partner && !confirm('Leave this chat?')) return;
  closeSocket();
  show('intro');
});

// ---------- deck ----------
// Small seeded shuffle so the daily cards are the same for everyone today.
function seeded(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}
function shuffle(list, rand = Math.random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
// The daily cards come from the global ones so everyone, anywhere, shares them.
function pickCards() {
  const all = DECK.map((_, i) => i);
  const global = all.filter((i) => !DECK[i].in);
  const day = Math.floor((Date.now() + 5.5 * 3600e3) / 864e5); // India date
  const daily = shuffle(global, seeded(day * 2654435761)).slice(0, DAILY_SHARED);
  const rest = shuffle((inIndia ? all : global).filter((i) => !daily.includes(i))).slice(0, PER_PERSON - daily.length);
  return shuffle(daily.concat(rest));
}

function startDeck() {
  picks = pickCards();
  if (gender === null) picks.push(GENDER_CARD);
  answers = '-'.repeat(DECK.length);
  deckIndex = 0;
  $('deck-total').textContent = picks.length;
  show('deck');
  renderStack();
}

function cardEl(card, i) {
  const el = document.createElement('div');
  el.className = 'card-swipe';
  el.style.setProperty('--tilt', `${(i % 2 ? 1 : -1) * (1 + (i % 3))}deg`);
  el.innerHTML = `<span class="stamp stamp-love">LOVE</span><span class="stamp stamp-hate">HATE</span>
    <span class="card-emoji"></span><h2 class="card-title"></h2><p class="card-sub"></p>
    <span class="card-num"></span>`;
  el.querySelector('.card-emoji').textContent = card.e;
  el.querySelector('.card-title').textContent = card.t;
  el.querySelector('.card-sub').textContent = card.s;
  el.querySelector('.card-num').textContent = `#${i + 1}`; // position in this person's deck
  return el;
}

function genderCardEl(i) {
  const el = cardEl({ e: '🎟️', t: 'Last one: you are…', s: 'Optional. Only used for match tokens, never shown to anyone. Left for man, right for woman.' }, i);
  el.classList.add('card-gender');
  el.querySelector('.stamp-love').textContent = 'WOMAN';
  el.querySelector('.stamp-hate').textContent = 'MAN';
  return el;
}

function setRound(id, emoji, label) {
  const b = $(id);
  b.innerHTML = `${emoji}<small>${label}</small>`;
  b.setAttribute('aria-label', label);
}

function renderStack() {
  const stack = $('stack');
  stack.textContent = '';
  const g = picks[deckIndex] === GENDER_CARD;
  $('s-deck').classList.toggle('asking', g);
  setRound('btn-hate', g ? '👨' : '💀', g ? 'Man' : 'Hate');
  setRound('btn-skip', '🤷', g ? 'Skip' : 'Meh');
  setRound('btn-love', g ? '👩' : '❤️', g ? 'Woman' : 'Love');
  for (let i = Math.min(deckIndex + 2, picks.length) - 1; i >= deckIndex; i--) {
    const el = picks[i] === GENDER_CARD ? genderCardEl(i) : cardEl(DECK[picks[i]], i);
    if (i === deckIndex) { el.classList.add('top'); dragify(el); }
    else el.classList.add('under');
    stack.appendChild(el);
  }
  $('deck-count').textContent = Math.min(deckIndex + 1, picks.length);
  $('progress-fill').style.width = `${(deckIndex / picks.length) * 100}%`;
}

let busy = false;
function decide(letter) {
  if (busy || deckIndex >= picks.length) return;
  busy = true;
  const top = $('stack').querySelector('.top');
  const dx = letter === 'L' ? 1 : letter === 'H' ? -1 : 0;
  if (top) {
    top.classList.add('fly');
    top.style.transform = dx ? `translate(${dx * 140}%, -4%) rotate(${dx * 24}deg)` : 'translateY(-120%) scale(.9)';
    top.style.opacity = '0';
    if (dx) top.classList.add(dx > 0 ? 'show-love' : 'show-hate');
  }
  if (navigator.vibrate) navigator.vibrate(12);
  const at = picks[deckIndex];
  if (at === GENDER_CARD) setGender(letter === 'L' ? 'f' : letter === 'H' ? 'm' : '');
  else answers = answers.slice(0, at) + letter + answers.slice(at + 1);
  deckIndex++;
  setTimeout(() => {
    busy = false;
    if (deckIndex >= picks.length) {
      store.set('ihd.answers', `${DECK_VERSION}:${answers}`);
      $('progress-fill').style.width = '100%';
      findMatch();
    } else renderStack();
  }, 230);
}

function dragify(el) {
  let startX = 0, startY = 0, dx = 0, dy = 0, dragging = false;
  el.addEventListener('pointerdown', (e) => {
    if (busy) return;
    dragging = true;
    startX = e.clientX; startY = e.clientY; dx = 0; dy = 0;
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dx = e.clientX - startX;
    dy = e.clientY - startY;
    el.style.transform = `translate(${dx}px, ${dy * 0.3}px) rotate(${dx / 14}deg)`;
    const p = Math.min(1, Math.abs(dx) / 90);
    el.style.setProperty('--pl', dx > 0 ? p : 0);
    el.style.setProperty('--ph', dx < 0 ? p : 0);
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    if (Math.abs(dx) > 90) return decide(dx > 0 ? 'L' : 'H');
    el.style.transform = '';
    el.style.setProperty('--pl', 0);
    el.style.setProperty('--ph', 0);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

$('btn-love').addEventListener('click', () => decide('L'));
$('btn-hate').addEventListener('click', () => decide('H'));
$('btn-skip').addEventListener('click', () => decide('S'));
document.addEventListener('keydown', (e) => {
  if (document.body.dataset.screen !== 'deck') return;
  if (e.key === 'ArrowRight') decide('L');
  else if (e.key === 'ArrowLeft') decide('H');
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') decide('S');
});

// ---------- waiting ----------
function renderTakes() {
  const love = [], hate = [];
  DECK.forEach((c, i) => {
    if (answers[i] === 'L') love.push(c);
    else if (answers[i] === 'H') hate.push(c);
  });
  const row = (label, cls, list) => list.length
    ? `<p class="takes-label">${label}</p><div class="chips">${list.slice(0, 6).map((c) => `<span class="chip ${cls}">${esc(c.e)} ${esc(c.t)}</span>`).join('')}${list.length > 6 ? `<span class="chip">+${list.length - 6}</span>` : ''}</div>` : '';
  $('takes').innerHTML = row('You love', 'chip-love', love) + row('You hate', 'chip-hate', hate)
    + '<p class="note">We look for someone who swiped the other way.</p>';
}

function setWaiting(sub) {
  $('wait-title').textContent = 'Hunting your opposite…';
  $('wait-sub').textContent = sub;
}

function findMatch() {
  show('wait');
  renderTakes();
  if (ws && ws.readyState === WebSocket.OPEN) {
    setWaiting('Looking for someone who disagrees with you…');
    send({ t: 'find' });
  } else {
    setWaiting('Connecting…');
    connect();
  }
}

$('redo').addEventListener('click', () => {
  if (ws && ws.readyState === WebSocket.OPEN) send({ t: 'cancel' });
  startDeck();
});
$('cancel').addEventListener('click', () => {
  closeSocket();
  show('intro');
});

// ---------- socket ----------
function connect() {
  closeSocket();
  wantOpen = true;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const q = new URLSearchParams({ v: DECK_VERSION, a: answers, n: nick });
  const sock = new WebSocket(`${proto}//${location.host}/ws?${q}`);
  ws = sock;
  sock.addEventListener('open', () => {
    sendPref();
    send({ t: 'find' });
    clearInterval(pingTimer);
    pingTimer = setInterval(() => { if (sock.readyState === WebSocket.OPEN) sock.send('ping'); }, 30000);
  });
  sock.addEventListener('message', (e) => {
    if (e.data === 'pong') return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onMessage(m);
  });
  sock.addEventListener('close', () => {
    if (ws !== sock) return;
    clearInterval(pingTimer);
    ws = null;
    if (!wantOpen) return;
    lostConnection();
  });
}

function closeSocket() {
  wantOpen = false;
  clearInterval(pingTimer);
  if (ws) { try { ws.close(1000); } catch {} }
  ws = null;
  partner = null;
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function lostConnection() {
  const screen = document.body.dataset.screen;
  if (screen === 'chat') {
    systemLine('Connection lost. Your chat ended.');
    endedChat(true);
  } else if (screen === 'wait') {
    $('wait-title').textContent = 'Lost connection';
    $('wait-sub').textContent = 'Check your internet, then tap Find again.';
    showRetry();
  }
  partner = null;
}

function showRetry() {
  const box = $('takes');
  const b = document.createElement('button');
  b.className = 'btn btn-yellow btn-wide';
  b.type = 'button';
  b.textContent = 'Find again';
  b.addEventListener('click', findMatch);
  box.prepend(b);
}

function setOnline(n) {
  if (typeof n !== 'number') return;
  $('online').textContent = n;
  $('online-pill').hidden = false;
}

function onMessage(m) {
  switch (m.t) {
    case 'hi': setOnline(m.online); break;
    case 'wait':
      setOnline(m.online);
      setWaiting(m.online > 1
        ? 'Finding the person who disagrees with you the most. This takes a few seconds.'
        : 'You\'re the only one here right now. Stay on this screen, or send the link to someone you disagree with.');
      break;
    case 'match': setOnline(m.online); startChat(m); tokenUsed(m); break;
    case 'tokens': if (typeof m.left === 'number') { paidLeft = m.left; renderToken(); } break;
    case 'refund': setPaidLeft(m.left, 'They left fast, so your token is back.'); break;
    case 'msg': bubble(m.x, 'them'); setTyping(false); break;
    case 'typing': setTyping(true); break;
    case 'left':
      systemLine(m.why === 'skipped' ? `${partner?.nick || 'They'} skipped you. Their loss.` : `${partner?.nick || 'They'} left the chat.`);
      endedChat(false);
      break;
    case 'slow': toast('Slow down a little.'); break;
    case 'reported': toast('Reported and blocked. Finding someone new…'); findMatch(); break;
    case 'mutual': toast(`🔥 It's mutual. You and ${m.nick} both swiped right.`, 4000); break;
    case 'kicked':
      wantOpen = false;
      show('intro');
      toast('You were reported by several people and removed. Be kind next time.', 5000);
      break;
  }
}

// ---------- chat ----------
function clashInfo(a, b) {
  const clashes = [];
  let shared = 0;
  for (let i = 0; i < DECK.length; i++) {
    if (!'LH'.includes(a[i] || '-') || !'LH'.includes(b[i] || '-')) continue;
    shared++;
    if (a[i] !== b[i]) clashes.push(i);
  }
  return { clashes, shared };
}

function verdict(pct, shared) {
  if (!shared) return 'Neither of you committed to anything';
  if (pct >= 0.8) return 'Polar opposites';
  if (pct >= 0.6) return 'Sworn enemies';
  if (pct >= 0.4) return 'Mildly annoying';
  return 'Suspiciously similar';
}

function startChat(m) {
  partner = { id: m.id, nick: m.nick, a: m.a };
  show('chat');
  $('them-nick').textContent = m.nick;
  $('them-avatar').textContent = m.nick.slice(0, 1).toUpperCase();
  $('them-status').textContent = 'Your opposite';
  $('log').textContent = '';
  $('text').disabled = false;
  $('send').disabled = false;
  $('next').textContent = 'Next ⏭';

  const { clashes, shared } = clashInfo(answers, m.a);
  const pct = shared ? clashes.length / shared : 0;
  $('clash-score').textContent = `You disagree on ${clashes.length} of ${shared}`;
  $('clash-tag').textContent = verdict(pct, shared);
  $('clash-fill').style.width = `${Math.round(pct * 100)}%`;
  const chips = $('clash-chips');
  chips.textContent = '';
  for (const i of clashes) {
    const c = DECK[i];
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = `${c.e} ${c.t} · you ${answers[i] === 'L' ? '❤️' : '💀'} them ${m.a[i] === 'L' ? '❤️' : '💀'}`;
    chips.appendChild(chip);
  }
  if (!clashes.length) chips.innerHTML = '<span class="chip">No clashes. Find something new to fight about.</span>';
  chips.prepend(shareBtn); // the chips are rebuilt for every match; the share button leads them
  lastClash = {
    them: m.nick, count: clashes.length, shared, pct, tag: verdict(pct, shared),
    rows: clashes.map((i) => ({ e: DECK[i].e, t: DECK[i].t, me: answers[i], them: m.a[i] })),
  };
  lastCard = null;
  clashCard(lastClash).then((blob) => { lastCard = blob; }).catch(() => {});

  systemLine(`You matched with ${m.nick}. Be nice, they're a real person. Never share your number or socials.`);
  if (clashes.length) {
    const c = DECK[clashes[Math.floor(Math.random() * clashes.length)]];
    const theyLove = m.a[DECK.indexOf(c)] === 'L';
    const line = `${theyLove ? 'You love' : 'You hate'} ${c.t.toLowerCase()}? Explain yourself.`;
    const li = document.createElement('li');
    li.className = 'sys';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icebreaker';
    b.textContent = `💡 Tap to say: "${line}"`;
    b.addEventListener('click', () => { $('text').value = line; $('text').focus(); li.remove(); });
    li.appendChild(b);
    $('log').appendChild(li);
  }
  if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
  setTimeout(() => $('text').focus({ preventScroll: true }), 50);
}

function scrollLog() {
  const log = $('log');
  log.scrollTop = log.scrollHeight;
}

function bubble(text, who) {
  const li = document.createElement('li');
  li.className = `msg ${who}`;
  li.textContent = text;            // plain text only, never HTML
  $('log').appendChild(li);
  scrollLog();
}

function systemLine(text) {
  const li = document.createElement('li');
  li.className = 'sys';
  li.textContent = text;
  $('log').appendChild(li);
  scrollLog();
}

function setTyping(on) {
  clearTimeout(typingTimer);
  $('them-status').textContent = on ? 'typing…' : (partner ? 'Your opposite' : 'Gone');
  if (on) typingTimer = setTimeout(() => setTyping(false), 7000);
}

// The chat is over (they left, or the connection dropped). Offer the swipe on them and
// a button to find the next opposite.
function endedChat(lost) {
  lastPartner = partner;
  partner = null;
  setTyping(false);
  $('them-status').textContent = 'Gone';
  $('text').disabled = true;
  $('send').disabled = true;
  $('next').textContent = 'Find next ⏭';
  if (lastPartner && !lost) $('log').appendChild(rateBox(lastPartner));
  const li = document.createElement('li');
  li.className = 'sys';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-yellow';
  b.textContent = 'Find my next opposite';
  b.addEventListener('click', findMatch);
  li.appendChild(b);
  $('log').appendChild(li);
  scrollLog();
}

// Swipe on a person after a chat: left blocks them, right is a quiet like.
function rateBox(p) {
  const li = document.createElement('li');
  li.className = 'sys rate';
  const label = document.createElement('p');
  label.textContent = `Swipe on ${p.nick}?`;
  const row = document.createElement('div');
  row.className = 'rate-row';
  const mk = (text, cls, v) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn btn-small ${cls}`;
    b.textContent = text;
    b.addEventListener('click', () => {
      send({ t: 'rate', id: p.id, v });
      label.textContent = v > 0 ? `You swiped right on ${p.nick}. If they swipe right too, you'll both know.` : `Swiped left. You won't see ${p.nick} again.`;
      row.remove();
    });
    return b;
  };
  row.append(mk('👎 Nope', 'btn-red', -1), mk('👍 Respect', 'btn-green', 1));
  li.append(label, row);
  return li;
}

$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('text');
  const text = input.value.trim().slice(0, 300);
  if (!text || !partner) return;
  if (!canSend()) return toast('Slow down a little.');
  send({ t: 'msg', x: text });
  bubble(text, 'me');
  input.value = '';
  input.focus();
});

let lastTypingSent = 0;
$('text').addEventListener('input', () => {
  const now = Date.now();
  if (!partner || now - lastTypingSent < 6000) return;
  lastTypingSent = now;
  send({ t: 'typing' });
});

$('next').addEventListener('click', () => {
  if (!partner) return findMatch();
  const p = partner;
  partner = null;
  lastPartner = p;
  send({ t: 'next' });
  show('wait');
  renderTakes();
  setWaiting('Looking for someone who disagrees with you…');
  $('takes').prepend(rateBox(p));
});

$('report').addEventListener('click', () => {
  const p = partner || lastPartner;
  if (!p) return;
  if (!confirm(`Report and block ${p.nick}? You'll never be matched with them again.`)) return;
  partner = null;
  send({ t: 'report' });
});

// Keep the composer above the on-screen keyboard on phones.
if (window.visualViewport) {
  const fit = () => document.documentElement.style.setProperty('--vh', `${window.visualViewport.height}px`);
  window.visualViewport.addEventListener('resize', () => {
    fit();
    if (document.body.dataset.screen !== 'chat') return;
    window.scrollTo(0, 0); // some phones scroll the page when the keyboard opens
    scrollLog();
  });
  fit();
}

// ---------- match tokens ----------
// Free token: clicking all four follow links (follows can't be checked) gives one, kept in
// this browser and used up the first time it lands. Paid tokens: bought through Dodo,
// counted by the matchmaker against a random pass code this browser keeps; strict, and
// spent only when the match lands. Your gender and wish go to the matchmaker only.
const FOLLOWS = ['x', 'c', 'u'];
const followCount = () => FOLLOWS.filter((f) => followed.includes(f)).length;
const unlocked = () => followCount() === FOLLOWS.length;
let freeUsed = store.get('ihd.free') === 'used';
let pass = store.get('ihd.pass') || '';
let paidLeft = 0;
let payOn = false;
let usePaid = true;
const freeAvail = () => unlocked() && !freeUsed;
const canPick = () => paidLeft > 0 || freeAvail();
const mode = () => (!want ? '' : paidLeft > 0 && usePaid ? 'paid' : freeAvail() ? 'free' : '');
const wantLabel = () => (want === 'f' ? 'a woman' : 'a man');
function sendPref() { send({ t: 'pref', g: gender || '', w: mode() ? want : '', pass, paid: mode() === 'paid' }); }

function setGender(g) {
  gender = g;
  store.set('ihd.g', g);
  renderToken();
  sendPref();
}

// Home screen: a button that opens the box in place. Waiting screen: the box sits
// right under the title, where people are looking while they wait.
let tokenOpen = false;
function placeToken(name) {
  const tok = $('token');
  if (name === 'wait') { $('wait-sub').after(tok); tok.hidden = false; }
  else if (name === 'intro') { $('token-open').after(tok); tok.hidden = !tokenOpen; }
  else tok.hidden = true;
}
$('token-open').addEventListener('click', () => {
  tokenOpen = !tokenOpen;
  $('token-open').setAttribute('aria-expanded', String(tokenOpen));
  placeToken('intro');
  if (tokenOpen) $('token').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

function renderToken() {
  const open = canPick();
  document.querySelectorAll('.step[data-follow]').forEach((a) => a.classList.toggle('done', followed.includes(a.dataset.follow)));
  $('token-lock').hidden = open;
  document.querySelectorAll('[data-want]').forEach((b) => {
    b.disabled = !open;
    b.setAttribute('aria-pressed', String(open && b.dataset.want === want));
  });
  document.querySelectorAll('[data-gender]').forEach((b) => b.setAttribute('aria-pressed', String(gender !== null && b.dataset.gender === gender)));
  $('token-buy').hidden = !payOn;
  $('paid-left').textContent = paidLeft > 0 ? `You have ${paidLeft} token${paidLeft === 1 ? '' : 's'}` : '';
  $('paid-anyone').hidden = !(paidLeft > 0 && want);
  $('paid-anyone').textContent = usePaid ? 'Match with anyone this time (keeps your token)' : 'Use my token again';
  const m = mode();
  const followsLeft = FOLLOWS.length - followCount();
  $('token-sub').textContent = m === 'paid'
    ? `Token on: you'll only be matched with someone who says they're ${wantLabel()}. ${paidLeft} left.`
    : m === 'free' ? `Free token on: about a 7 in 10 chance your next match is ${wantLabel()}.`
    : freeAvail() || paidLeft > 0 ? 'Now pick who you want to meet.'
    : freeUsed ? `Your free token is used.${payOn ? ' Buy a token to choose again.' : ''}`
    : `Do ${FOLLOWS.length === 2 ? 'both' : `all ${FOLLOWS.length}`} for a free token.${followCount() ? ` ${followsLeft} left.` : ''}`;
  $('teaser-sub').textContent = m === 'paid' ? `Token on: ${want === 'f' ? 'women' : 'men'} only ✓ (${paidLeft} left)`
    : m === 'free' ? `Free token on: mostly ${want === 'f' ? 'women' : 'men'} ✓`
    : open ? 'Token ready! Tap to pick who you meet.'
    : freeUsed && payOn ? 'Free token used. Get a token to choose again.'
    : 'Women, men or anyone. Free.';
}

// After a match: the matchmaker says which token it used, only to its holder.
function tokenUsed(m) {
  if (m.tok === 'paid') {
    paidLeft = m.left || 0;
    toast(`Token used: they say they're ${wantLabel()}. ${paidLeft} left.`, 4000);
  } else if (m.tok === 'free') {
    freeUsed = true;
    store.set('ihd.free', 'used');
    toast(`Free token used: they say they're ${wantLabel()}.`, 4000);
  } else return;
  renderToken();
  sendPref();
}

function setPaidLeft(n, note) {
  paidLeft = n || 0;
  renderToken();
  sendPref();
  if (note) toast(note, 4000);
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

// Payments: the buy button only appears when the site says they're switched on.
async function loadTokens() {
  const cfg = await api('/api/token/config').catch(() => null);
  payOn = Boolean(cfg?.ok && cfg.data.enabled);
  if (cfg?.data?.price) $('token-price').textContent = cfg.data.price;
  if (pass) {
    const b = await api('/api/token/balance', { pass }).catch(() => null);
    if (b?.ok) paidLeft = b.data.remaining || 0;
  }
  renderToken();
  const q = new URLSearchParams(location.search);
  const pid = q.get('payment_id');
  if (pid) {
    history.replaceState(null, '', location.pathname);
    if (q.get('status') && q.get('status') !== 'succeeded') toast("That payment didn't go through.", 4000);
    else claimPayment(pid);
  }
}

// Dodo sends the buyer back right away; the payment can take a few seconds to settle.
async function claimPayment(id, tries = 6) {
  const r = await api('/api/token/claim', { payment_id: id, pass }).catch(() => null);
  if (r?.ok) {
    pass = r.data.pass;
    store.set('ihd.pass', pass);
    openTokenBox();
    return setPaidLeft(r.data.remaining, r.data.already ? `Restored: you have ${r.data.remaining} token${r.data.remaining === 1 ? '' : 's'}.` : 'Token added! Now pick who you want to meet.');
  }
  const settling = r?.status === 402 && ['processing', 'requires_customer_action', 'requires_confirmation'].includes(r.data.status);
  if ((settling || !r || r.status >= 500) && tries > 1) {
    toast('Confirming your payment…');
    return setTimeout(() => claimPayment(id, tries - 1), 3000);
  }
  toast(r?.data?.error || 'Could not add the token. Use "Restore with payment ID" with the ID from your receipt.', 6000);
}

function openTokenBox() {
  if (document.body.dataset.screen !== 'intro' || tokenOpen) return;
  $('token-open').click();
}

$('buy-token').addEventListener('click', async () => {
  const b = $('buy-token');
  b.disabled = true;
  const r = await api('/api/token/buy', {}).catch(() => null);
  if (r?.ok && r.data.url) { location.href = r.data.url; return; }
  b.disabled = false;
  toast(r?.data?.error || 'Could not open checkout, try again.');
});
$('restore-token').addEventListener('click', () => {
  const id = (prompt('Paste your payment ID. It starts with "pay_" and is in your payment receipt email.') || '').trim();
  if (id) claimPayment(id, 1);
});
$('paid-anyone').addEventListener('click', () => {
  usePaid = !usePaid;
  renderToken();
  sendPref();
});

document.querySelectorAll('[data-follow]').forEach((a) => a.addEventListener('click', () => {
  if (!followed.includes(a.dataset.follow)) followed += a.dataset.follow;
  store.set('ihd.follow', followed);
  const was = !$('token-lock').hidden;
  renderToken();
  if (was && unlocked() && !freeUsed) { toast('Free token unlocked! Now pick who you want to meet.'); sendPref(); }
}));
document.querySelectorAll('[data-want]').forEach((b) => b.addEventListener('click', () => {
  want = b.dataset.want;
  store.set('ihd.w', want);
  renderToken();
  sendPref();
  if (want) toast(mode() === 'paid' ? `Done. You'll only meet people who say they're ${want === 'f' ? 'women' : 'men'}.` : `Done. You'll mostly meet ${want === 'f' ? 'women' : 'men'}.`);
}));
document.querySelectorAll('[data-gender]').forEach((b) => b.addEventListener('click', () => setGender(b.dataset.gender)));
renderToken();
loadTokens();

// ---------- share card ----------
// A post-ready image of this match, drawn on a canvas. It's made when the chat starts so
// the share sheet can open straight from the tap (iPhones only allow that right away).
let lastClash = null;
let lastCard = null;
const shareBtn = $('share-clash');

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  while (text.length > 1 && ctx.measureText(`${text}…`).width > max) text = text.slice(0, -1);
  return `${text}…`;
}

function box(ctx, x, y, w, h, r, fill, stroke, line) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = line; ctx.strokeStyle = stroke; ctx.stroke(); }
}

async function clashCard(c) {
  try { await document.fonts.ready; } catch {}
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const ink = '#1f1b16', yellow = '#f6d868', hate = '#ff6b5b', muted = '#7b7367';
  const disp = '"Bricolage Grotesque", Inter, system-ui, sans-serif';
  const body = 'Inter, system-ui, sans-serif';

  x.fillStyle = '#faf6ec';
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#e9e1cd';
  for (let yy = 24; yy < H; yy += 36) for (let xx = 24; xx < W; xx += 36) { x.beginPath(); x.arc(xx, yy, 2.2, 0, 7); x.fill(); }

  x.save();
  x.translate(W / 2, 74);
  x.rotate(-0.02);
  x.fillStyle = ink;
  x.fillRect(-W, -40, W * 2, 80);
  x.fillStyle = yellow;
  x.font = `800 30px ${disp}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('NO LOGIN  ✕  OPPOSITES ONLY  ✕  I HATE DATING  ✕  NO LOGIN', 0, 2);
  x.restore();

  const L = 70, CW = W - 2 * L, top = 170, CH = 900;
  box(x, L, top + 14, CW, CH, 44, ink);
  box(x, L, top, CW, CH, 44, '#fffdf7', ink, 6);
  x.textAlign = 'left';
  x.textBaseline = 'alphabetic';
  let y = top + 110;
  x.fillStyle = muted;
  x.font = `700 32px ${body}`;
  x.fillText('I MATCHED WITH MY TOTAL OPPOSITE', L + 60, y);
  y += 96;
  x.fillStyle = ink;
  x.font = `800 80px ${disp}`;
  x.fillText(fit(x, `Me vs ${c.them}`, CW - 120), L + 60, y);
  y += 84;
  x.font = `800 52px ${disp}`;
  x.fillText(c.shared ? `We disagree on ${c.count} of ${c.shared}` : 'We agree on nothing yet', L + 60, y);
  y += 60;
  x.fillStyle = '#c8322a';
  x.font = `800 30px ${body}`;
  x.fillText(c.tag.toUpperCase(), L + 60, y);
  y += 34;
  box(x, L + 60, y, CW - 120, 34, 17, '#fffdf7', ink, 5);
  if (c.pct > 0) box(x, L + 63, y + 3, Math.max(28, (CW - 126) * c.pct), 28, 14, hate);
  y += 100;
  x.font = `600 40px ${body}`;
  const rows = c.rows.slice(0, 5);
  if (!rows.length) { x.fillStyle = muted; x.fillText('Suspiciously similar. We agreed on everything.', L + 60, y); }
  for (const r of rows) {
    const mark = (v) => (v === 'L' ? '❤️' : '💀');
    x.fillStyle = ink;
    x.fillText(fit(x, `${r.e} ${r.t}`, CW - 480), L + 60, y);
    x.textAlign = 'right';
    x.fillText(`me ${mark(r.me)}  them ${mark(r.them)}`, L + CW - 60, y);
    x.textAlign = 'left';
    y += 74;
  }
  if (c.rows.length > rows.length) { x.fillStyle = muted; x.font = `600 34px ${body}`; x.fillText(`+${c.rows.length - rows.length} more fights`, L + 60, y); }

  box(x, L, 1120, CW, 170, 36, yellow, ink, 6);
  x.fillStyle = ink;
  x.font = `700 40px ${body}`;
  x.fillText('Find your total opposite →', L + 50, 1188);
  x.font = `800 64px ${disp}`;
  x.fillText('ihatedating.app', L + 50, 1258);

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'));
}

shareBtn.addEventListener('click', async () => {
  if (!lastClash) return;
  const text = `Matched with my total opposite on ihatedating.app: we disagree on ${lastClash.count} of ${lastClash.shared} 💀`;
  try {
    const blob = lastCard || await clashCard(lastClash);
    const file = new File([blob], 'my-opposite.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-opposite.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Image saved. Post it with ihatedating.app 🔥', 4000);
  } catch (e) {
    if (e?.name !== 'AbortError') toast('Could not make the image, try again.');
  }
});

// ---------- $HATE ----------
$('copy-ca').addEventListener('click', async () => {
  const ca = $('ca').textContent.trim();
  try { await navigator.clipboard.writeText(ca); toast('Address copied'); }
  catch { getSelection().selectAllChildren($('ca')); toast('Long-press the address to copy it'); }
});

// ---------- sponsors ----------
// Paid slots come from sponsors.js; the rest show as open, plus one tile on how to book.
function renderSponsors() {
  const arrow = '<span class="sponsor-arrow" aria-hidden="true">→</span>';
  const tiles = SPONSORS.slice(0, SLOTS).map((s) => `<a class="sponsor" href="${esc(s.url)}" target="_blank" rel="sponsored noopener">
      ${s.logo ? `<img class="sponsor-logo" src="${esc(s.logo)}" alt="" loading="lazy">` : `<span class="sponsor-logo sponsor-initial">${esc(String(s.name).slice(0, 1).toUpperCase())}</span>`}
      <span class="sponsor-text"><b>${esc(s.name)}${s.badge ? `<span class="sponsor-badge">${esc(s.badge)}</span>` : ''}</b><span>${esc(s.tagline || '')}</span></span>
      ${arrow}
    </a>`);
  while (tiles.length < SLOTS) {
    tiles.push(`<a class="sponsor open" href="${esc(CONTACT_URL)}" target="_blank" rel="noopener">
      <span class="sponsor-logo sponsor-plus" aria-hidden="true">+</span>
      <span class="sponsor-text"><b>Your brand here</b><span>This slot is open · DM me on X</span></span>
      ${arrow}
    </a>`);
  }
  tiles.push(`<a class="sponsor cta" href="${esc(CONTACT_URL)}" target="_blank" rel="noopener">
      <span class="sponsor-logo sponsor-mail" aria-hidden="true">✉</span>
      <span class="sponsor-text"><b>Want one of these slots?</b><span>DM @Nihal_rodge on X for ads and sponsorships</span></span>
      ${arrow}
    </a>`);
  $('sponsor-grid').innerHTML = tiles.join('');
}
renderSponsors();
show('intro');
