'use strict';
// ============================================================
//  Wild Party — browser client
// ============================================================
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

const AVATARS = ['🦊', '🐼', '🐸', '🐯', '🦄', '🐙', '🐵', '🐧', '🦁', '🐨', '🐰', '🐻', '🐶', '🐱', '🐲', '🦖', '🐝', '🦉', '🐳', '🦩', '🤠', '👽', '🤡', '👻'];
const COLORS = ['red', 'yellow', 'green', 'blue'];
const CNAME = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', wild: 'Wild' };
const EMOTES = ['😂', '😎', '😡', '😭', '👍', '🔥', '🎉', '🤡', '😱', '💀', '🙏', '🥳'];
const PHRASES = ['Hurry up! ⏰', 'Nice move! 👏', 'Noooo! 😭', 'Watch out 😈', 'Oops 🙈', 'GG! 🤝', 'So lucky 🍀', 'I\'m coming for you 👀'];
const FUNNY = ['Captain', 'Sneaky', 'Lucky', 'Wild', 'Turbo', 'Fancy', 'Silly', 'Mega', 'Sir', 'Lady'];
const FUNNY2 = ['Pancake', 'Noodle', 'Taco', 'Waffle', 'Pickle', 'Muffin', 'Potato', 'Nugget', 'Banana', 'Biscuit'];

const PLAYER_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10];

// ---- themes (saved per device; every player picks their own look)
const BG_THEMES = [
  { id: 'sunny', name: 'Sunny', color: '#4fc3ff', decor: ['🌳', '🌲', '🏠', '🌴', '🌻', '🍄'] },
  { id: 'night', name: 'Night Party', color: '#1e1250', decor: ['🪩', '🎈', '🎉', '🎶', '🕺', '💃'] },
  { id: 'ocean', name: 'Ocean', color: '#1593d6', decor: ['🌴', '🐚', '🦀', '⛱️', '🐠', '🐢'] },
  { id: 'candy', name: 'Candy', color: '#ffb3d9', decor: ['🍭', '🍩', '🧁', '🍬', '🍰', '🍓'] },
  { id: 'space', name: 'Space', color: '#0b0b2b', decor: ['🚀', '🛸', '🌙', '⭐', '👽', '🪐'] },
];
const CARD_THEMES = [
  { id: 'classic', name: 'Classic' },
  { id: 'neon', name: 'Neon' },
  { id: 'pastel', name: 'Pastel' },
  { id: 'minimal', name: 'Minimal' },
];

const prefs = load('wp_prefs', { hints: true, suggest: true, fast: false, sort: true, bg: 'sunny', cards: 'classic' });
if (!BG_THEMES.some(t => t.id === prefs.bg)) prefs.bg = 'sunny';
if (!CARD_THEMES.some(t => t.id === prefs.cards)) prefs.cards = 'classic';
const profile = load('wp_profile', {
  name: FUNNY[Math.floor(Math.random() * 10)] + ' ' + FUNNY2[Math.floor(Math.random() * 10)],
  avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)], players: 4,
});
if (!PLAYER_COUNTS.includes(profile.players)) profile.players = 4;
const S = {
  ws: null, me: null, token: localStorage.getItem('wp_token'), room: null, game: null, retry: 0,
  clockOffset: 0, busy: false, chatOpen: false, unread: 0, handEls: new Map(), seatEls: {},
  dispCount: {}, prevCurrent: null, resultKey: null, layoutKey: '', lastTick: 0, pendingJoin: null,
  gen: 0, replaced: false, picking: null, oppOrder: [], ignorePop: false,
};

// ============================================================ card art
const SVG = {
  skip: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M6.4 17.6 17.6 6.4" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/></svg>',
  reverse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9h14l-4-4"/><path d="M20.5 15h-14l4 4"/></svg>',
};
function label(v) { return v === 'draw2' ? '+2' : v === 'wild4' ? '+4' : v === 'wild' ? '★' : v === 'skip' || v === 'reverse' ? SVG[v] : v; }
function cardEl(c, theme = prefs.cards) {
  const el = document.createElement('div');
  el.className = `card c-${c.color} t-${theme}`;
  el.dataset.id = c.id;
  const lab = label(c.value);
  const big = c.value === 'wild' ? '' : lab;
  const u = c.value === '6' || c.value === '9' ? ' style="text-decoration:underline;text-decoration-thickness:.07em;text-underline-offset:.08em"' : '';
  el.innerHTML = `<div class="inner"><span class="corner tl">${lab}</span><div class="blob"><div class="big"${u}>${big}</div></div><span class="corner br">${lab}</span></div>`;
  return el;
}
function backEl(theme = prefs.cards) {
  const el = document.createElement('div');
  el.className = `card back t-${theme}`;
  el.innerHTML = '<div class="inner"><div class="back-logo">WILD<small>PARTY</small></div></div>';
  return el;
}
const miniCard = c => `<span class="mini ${c.color}">${c.value === 'skip' ? '⊘' : c.value === 'reverse' ? '⇄' : label(c.value)}</span>`;
const chip = col => `<span class="chip ${col}"><i></i>${CNAME[col]}</span>`;
const cardRot = id => ((id * 47) % 31) - 15;
// card colors come from the card theme (--k-*), so rings / bursts / chips match the cards
const cssColor = col => getComputedStyle(document.body).getPropertyValue('--k-' + (col === 'wild' || !col ? 'wild' : col)).trim() || '#fff';

// ============================================================ background
(function buildBackground() {
  const bg = $('#bg');
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('div');
    c.className = 'cloud';
    const w = 90 + Math.random() * 160;
    Object.assign(c.style, { width: w + 'px', height: w * 0.32 + 'px', top: (3 + Math.random() * 40) + '%', animationDuration: (50 + Math.random() * 60) + 's', animationDelay: (-Math.random() * 90) + 's' });
    bg.appendChild(c);
  }
  for (let i = 0; i < 70; i++) { // night / space themes
    const st = document.createElement('div');
    st.className = 'star';
    const sz = 1 + Math.random() * 2.5;
    Object.assign(st.style, { width: sz + 'px', height: sz + 'px', left: Math.random() * 100 + '%', top: Math.random() * 100 + '%', animationDelay: (-Math.random() * 4) + 's', animationDuration: (2 + Math.random() * 3) + 's' });
    bg.appendChild(st);
  }
  for (let i = 0; i < 9; i++) {
    const card = { id: i, color: [...COLORS, 'wild'][i % 5], value: ['7', 'skip', 'draw2', 'reverse', 'wild4', '3', '9', 'wild', '0'][i] };
    const f = i % 3 === 0 ? backEl() : cardEl(card);
    f.classList.add('floaty');
    f.style.setProperty('--cw', (34 + Math.random() * 30) + 'px');
    Object.assign(f.style, { left: (Math.random() * 95) + '%', animationDuration: (18 + Math.random() * 20) + 's', animationDelay: (-Math.random() * 30) + 's' });
    bg.appendChild(f);
  }
  // direction ring arrows (clockwise)
  const pt = a => [100 * Math.cos(a * Math.PI / 180), 100 * Math.sin(a * Math.PI / 180)];
  let paths = '';
  for (let k = 0; k < 3; k++) {
    const a0 = k * 120 + 12, a1 = k * 120 + 100;
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    const r = a1 * Math.PI / 180, tx = -Math.sin(r), ty = Math.cos(r); // tangent (clockwise)
    const ax = (ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [x1 - 22 * (tx * c - ty * s), y1 - 22 * (tx * s + ty * c)]; };
    const [p1x, p1y] = ax(0.55), [p2x, p2y] = ax(-0.55);
    paths += `<path d="M${x0} ${y0} A100 100 0 0 1 ${x1} ${y1}"/><path d="M${p1x} ${p1y} L${x1} ${y1} L${p2x} ${p2y}"/>`;
  }
  $('#dirRing').innerHTML = `<svg viewBox="-125 -125 250 250" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity=".7">${paths}</svg>`;
})();

function applyTheme() {
  const bg = BG_THEMES.find(t => t.id === prefs.bg) || BG_THEMES[0];
  document.body.dataset.bg = bg.id;
  document.body.dataset.cards = prefs.cards;
  document.querySelectorAll('#planet .tree').forEach((el, i) => { el.textContent = bg.decor[i % bg.decor.length]; });
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = bg.color;
  // restyle every card already on screen (hand, pile, deck, background)
  document.querySelectorAll('.card').forEach(el => {
    if (el.closest('.theme-pick')) return;
    el.className = el.className.replace(/\bt-[a-z]+/, 't-' + prefs.cards);
  });
  if (S.room && S.room.game && !pumping) renderGame(S.room); // recolor the pile / ring with the new palette
}
applyTheme();

// ============================================================ connection
function connect() {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  S.ws = ws;
  ws.onopen = () => {
    S.retry = 0; connBanner(false);
    send({ t: 'hello', token: S.token, name: profile.name, avatar: profile.avatar });
  };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = () => {
    if (S.ws !== ws || S.replaced) return;
    connBanner(true);
    setTimeout(connect, Math.min(5000, 400 * (++S.retry)));
  };
}
function send(o) {
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o));
  else toast('Connecting… try again in a second');
}
function connBanner(show) {
  let el = $('#connBanner');
  if (show && !el) { el = document.createElement('div'); el.id = 'connBanner'; el.className = 'conn'; el.textContent = '📡 Reconnecting…'; document.body.appendChild(el); }
  if (!show && el) el.remove();
}

function onMsg(m) {
  switch (m.t) {
    case 'welcome':
      S.me = m.id; S.token = m.token; localStorage.setItem('wp_token', m.token);
      setTimeout(() => { if (!S.room && S.pendingJoin) { send({ t: 'join', code: S.pendingJoin }); S.pendingJoin = null; } }, 300);
      break;
    case 'room':
      // measure clock skew when the message ARRIVES (rendering waits for animations)
      if (m.room && m.room.game) S.clockOffset = m.room.game.now - Date.now();
      enqueue(m.room, m.events || []);
      break;
    case 'replaced': // the same player opened the game in another tab
      S.replaced = true; S.gen++; Q.length = 0;
      showReplaced();
      break;
    case 'chat': addChat(m.msg); break;
    case 'chatHistory': $('#chatList').innerHTML = ''; m.list.forEach(x => addChat(x, true)); break;
    case 'emote': showEmote(m.pid, m.emoji); break;
    case 'error': S.busy = false; toast(m.msg); Sound.play('error'); break;
    case 'list': renderRoomList(m.list); break;
    case 'left': case 'kicked':
      S.gen++; Q.length = 0; S.room = null; S.game = null; S.layoutKey = ''; S.picking = null;
      closeModal(); showScreen('home');
      if (m.t === 'kicked') toast('You were removed from the room');
      break;
  }
}

// ============================================================ update queue (animations first, then state)
const Q = [];
let pumping = false;
function enqueue(room, events) { Q.push({ room, events, gen: S.gen }); if (!pumping) pump(); }
async function pump() {
  pumping = true;
  while (Q.length) {
    const u = Q.shift();
    if (u.gen !== S.gen) continue;
    try { await playEvents(u.events, u.room); } catch (e) { console.error(e); }
    if (u.gen !== S.gen) continue; // left / kicked while the animation was playing
    try { applyRoom(u.room); } catch (e) { console.error(e); }
  }
  pumping = false;
}

function showScreen(name) {
  const prev = document.body.dataset.screen;
  for (const s of ['home', 'lobby', 'game']) $('#' + s).classList.toggle('hidden', s !== name);
  document.body.dataset.screen = name;
  if (name === 'home') { closeChat(); Sound.setMode('menu'); dropBackGuard(); }
  else armBackGuard();
  if (name === 'game' && prev !== 'game') requestAnimationFrame(layoutSeats);
}

// ---- phone / browser back button: lobby -> home, game -> "leave?" confirm, closes popups first
function armBackGuard() { if (!(history.state && history.state.wp)) history.pushState({ wp: 1 }, ''); }
function dropBackGuard() { if (history.state && history.state.wp) { S.ignorePop = true; history.back(); } }
window.addEventListener('popstate', () => {
  if (S.ignorePop) { S.ignorePop = false; if (document.body.dataset.screen !== 'home') armBackGuard(); return; }
  const scr = document.body.dataset.screen;
  const modal = $('#modal');
  const modalOpen = !modal.classList.contains('hidden');
  if (scr === 'home') { if (modalOpen && modal.dataset.closable === '1') closeModal(); return; }
  if (scr === 'lobby' && !modalOpen && !S.chatOpen) { Sound.play('click'); send({ t: 'leave' }); return; }
  armBackGuard(); // stay on this screen
  if (modalOpen) { if (modal.dataset.closable === '1') closeModal(); return; }
  if (S.chatOpen) { closeChat(); return; }
  if (scr === 'game') confirmLeave();
});

function applyRoom(room, opts = {}) {
  if (!room) return;
  S.room = room;
  S.me = room.you;
  if (room.status === 'lobby') {
    S.game = null; S.resultKey = null;
    if ($('#modal').dataset.kind === 'results') closeModal();
    showScreen('lobby');
    Sound.setMode('menu');
    renderLobby(room);
  } else {
    showScreen('game');
    Sound.setMode('game');
    renderGame(room, opts);
  }
}
const member = id => (S.room && S.room.members.find(m => m.id === id)) || { name: '???', avatar: '❓' };

// ============================================================ lobby
function renderLobby(room) {
  const isHost = room.hostId === S.me;
  const st = room.settings;
  $('#roomCode').textContent = room.code;
  $('#seatCount').textContent = `(${room.members.length}/${st.maxPlayers})`;
  $('#hostNote').textContent = isHost ? '· you are the host 👑' : '· host decides';
  const grid = $('#seatsGrid');
  grid.innerHTML = '';
  grid.classList.toggle('many', st.maxPlayers > 6);
  room.members.forEach(m => {
    const d = document.createElement('div');
    d.className = 'seat-card' + (m.id === S.me ? ' me' : '');
    d.innerHTML = `<div class="av">${esc(m.avatar)}</div><div style="min-width:0"><div class="nm">${esc(m.name)}</div>
      <div class="tag">${m.id === room.hostId ? '👑 Host' : m.isBot ? '🤖 Bot · ' + st.botLevel : m.connected ? '✅ Ready' : '💤 Away'}${m.id === S.me ? ' · You' : ''}</div></div>`;
    if (isHost && m.id !== S.me) {
      const k = document.createElement('button'); k.className = 'kick'; k.title = 'Remove'; k.textContent = '✖';
      k.onclick = () => { Sound.play('click'); send({ t: 'kick', id: m.id }); };
      d.appendChild(k);
    }
    grid.appendChild(d);
  });
  for (let i = room.members.length; i < st.maxPlayers; i++) {
    const d = document.createElement('div');
    d.className = 'seat-card empty';
    d.innerHTML = isHost ? '➕ Add bot or invite a friend' : 'Waiting for player…';
    if (isHost) { d.style.cursor = 'pointer'; d.onclick = () => { Sound.play('click'); send({ t: 'addBot' }); }; }
    grid.appendChild(d);
  }

  const list = $('#settingsList');
  list.innerHTML = '';
  const sel = (key, t, d, opts) => {
    const row = document.createElement('div'); row.className = 'set-row';
    row.innerHTML = `<div><div class="t">${t}</div><div class="d">${d}</div></div>`;
    const s = document.createElement('select'); s.disabled = !isHost;
    for (const [v, l] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = l; if (String(st[key]) === String(v)) o.selected = true; s.appendChild(o); }
    s.onchange = () => { Sound.play('click'); send({ t: 'settings', settings: { [key]: key === 'botLevel' ? s.value : Number(s.value) } }); };
    row.appendChild(s); list.appendChild(row);
  };
  const sw = (key, t, d) => {
    const row = document.createElement('div'); row.className = 'set-row';
    row.innerHTML = `<div><div class="t">${t}</div><div class="d">${d}</div></div>`;
    const b = document.createElement('button'); b.className = 'switch' + (st[key] ? ' on' : ''); b.disabled = !isHost;
    b.onclick = () => { Sound.play('click'); send({ t: 'settings', settings: { [key]: !st[key] } }); };
    row.appendChild(b); list.appendChild(row);
  };
  sel('maxPlayers', 'Players', 'Table size (7+ uses 2 decks)', PLAYER_COUNTS.map(n => [n, n + ' players']));
  sel('scoreTarget', 'Win target', 'Points to win the match', [[0, 'Single round'], [100, '100 pts'], [200, '200 pts'], [300, '300 pts'], [500, '500 pts (official)']]);
  sel('turnTime', 'Turn timer', 'Auto-draw when time runs out', [[0, 'Off'], [15, '15 s'], [20, '20 s'], [30, '30 s'], [45, '45 s'], [60, '60 s']]);
  sel('botLevel', 'Bot brains', 'How clever bots play', [['easy', '😴 Easy'], ['normal', '🙂 Normal'], ['hard', '😈 Hard']]);
  sw('stacking', 'Stacking +2 / +4', 'Pass the pain along!');
  sw('sevenO', 'Seven-O', '7 = swap hands · 0 = rotate hands');
  sw('jumpIn', 'Jump-In', 'Play an identical card out of turn');
  sw('drawToMatch', 'Draw until match', 'Keep drawing until you can play');
  sw('isPublic', 'Public room', 'Show in Quick Match & room list');

  $('#btnAddBot').style.display = isHost ? '' : 'none';
  $('#btnAddBot').disabled = room.members.length >= st.maxPlayers;
  const start = $('#btnStart');
  start.disabled = !isHost || room.members.length < 2;
  start.textContent = isHost ? (room.members.length < 2 ? 'Need 2+ players' : '▶ Start game') : '⏳ Waiting for host…';
}

// ============================================================ game rendering
// Opponents sit on an arc over the top of the table, in turn order (clockwise from your left).
// Points are spaced by arc length so big tables (up to 9 opponents) never pile up at the sides.
function arcPoints(m, cx, cy, rx, ry, a0, a1) {
  if (m === 1) return [{ x: cx, y: cy - ry, a: 270 }];
  const N = 240, pts = [], cum = [0];
  for (let i = 0; i <= N; i++) {
    const a = a0 + (a1 - a0) * i / N, t = a * Math.PI / 180;
    pts.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t), a });
    if (i) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const L = cum[N];
  return Array.from({ length: m }, (_, k) => {
    const want = L * k / (m - 1);
    let i = cum.findIndex(c => c >= want - 0.01);
    return pts[i < 0 ? N : i];
  });
}
function layoutSeats() {
  const ids = S.oppOrder;
  const seats = $('#seats');
  if (!ids.length || document.body.dataset.screen !== 'game') return;
  const W = innerWidth, H = innerHeight;
  const portrait = H > W * 1.1;
  const short = !portrait && H <= 560; // phone held sideways (matches the CSS max-height: 560px)
  const m = ids.length;
  seats.classList.toggle('crowded', m >= (portrait ? 4 : short ? 3 : 5));
  seats.classList.toggle('packed', m >= 7);
  const first = S.seatEls[ids[0]];
  const av = (first && first.querySelector('.avatar-wrap').offsetHeight) || 60;
  // widest a seat can get (long names are cut at the label's max-width), so the side seats never touch the edge
  const nmMax = first ? parseFloat(getComputedStyle(first.querySelector('.seat-info .nm')).maxWidth) || 100 : 100;
  const blockW = Math.max(av, nmMax + 22, ...ids.map(id => (S.seatEls[id] ? S.seatEls[id].offsetWidth : 0)));
  // stay below the top bar (and the emote bar when it is showing)
  let topLimit = $('#topbar').getBoundingClientRect().bottom;
  const eb = $('#emoteBar');
  if (eb.offsetParent && !eb.classList.contains('open')) topLimit = Math.max(topLimit, eb.getBoundingClientRect().bottom);
  const top = topLimit + av / 2 + (short ? 4 : 8);
  // sideways phones: let the sides curve further down
  const sideY = Math.max(top + 40, H * (portrait ? 0.35 : short ? 0.45 : 0.37));
  const rx = Math.max(40, W / 2 - blockW / 2 - 4);
  const ry = sideY - top;
  const spread = m <= 3 ? 0 : Math.min(portrait ? 26 : short ? 50 : 30, (m - 3) * (short ? 10 : 7));
  const pts = arcPoints(m, W / 2, sideY, rx, ry, 180 - spread, 360 + spread);
  ids.forEach((pid, k) => {
    const el = S.seatEls[pid];
    if (!el) return;
    el.style.left = Math.round(pts[k].x) + 'px';
    el.style.top = Math.round(pts[k].y) + 'px';
    el.classList.toggle('upper', pts[k].y < top + ry * 0.5); // chat bubble goes below these seats
  });
}
window.addEventListener('resize', () => requestAnimationFrame(layoutSeats));

function renderGame(room, opts = {}) {
  const g = room.game;
  S.game = g;
  const dealing = !!opts.dealing;
  const me = S.me;
  const myTurn = g.current === me;

  $('#roundPill').innerHTML = `Round <b>${g.round}</b>${room.settings.scoreTarget ? ` · to <b>${room.settings.scoreTarget}</b>` : ''}`;

  // ---- seats
  const ids = g.players.map(p => p.id);
  const mi = Math.max(0, ids.indexOf(me));
  const others = ids.slice(mi + 1).concat(ids.slice(0, mi)).filter(id => id !== me);
  const layoutKey = ids.join(',') + '|' + me;
  if (layoutKey !== S.layoutKey) {
    S.layoutKey = layoutKey;
    const seats = $('#seats');
    seats.innerHTML = '';
    S.seatEls = {};
    S.oppOrder = others;
    const mk = (pid, p) => {
      const el = document.createElement('div');
      el.className = 'seat ' + (p === 'me' ? 'pos-me' : 'opp');
      el.dataset.pid = pid;
      el.innerHTML = `<div class="avatar-wrap"><svg class="timer" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" stroke-dasharray="289" stroke-dashoffset="289"/></svg><div class="avatar"></div></div>
        <div class="seat-info"><div class="nm"></div><div class="meta"></div></div>${p === 'me' ? '' : '<div class="mini-hand"></div>'}`;
      seats.appendChild(el);
      S.seatEls[pid] = el;
    };
    others.forEach(pid => mk(pid, 'opp'));
    mk(me, 'me');
    requestAnimationFrame(layoutSeats);
  }
  for (const p of g.players) {
    const el = S.seatEls[p.id];
    if (!el) continue;
    const m = member(p.id);
    const count = dealing ? 0 : p.count;
    S.dispCount[p.id] = count;
    el.querySelector('.avatar').textContent = m.avatar;
    el.querySelector('.nm').textContent = (p.id === me ? 'You' : m.name) + (m.isBot ? ' 🤖' : '');
    el.querySelector('.meta').innerHTML = `🃏 <b>${count}</b><span class="pts"> · ${p.score} pts</span>`;
    el.classList.toggle('active', !dealing && g.current === p.id && ['playing', 'firstColor', 'wild4Decision'].includes(g.phase));
    el.classList.toggle('away', !m.connected);
    let tag = el.querySelector('.uno-tag');
    const showUno = !dealing && count === 1;
    if (showUno && !tag) { tag = document.createElement('div'); tag.className = 'uno-tag'; el.querySelector('.avatar-wrap').appendChild(tag); }
    if (tag) { if (!showUno) tag.remove(); else tag.textContent = p.unoCalled ? 'UNO!' : '1 card!'; }
    let dl = el.querySelector('.tag-dealer');
    if (p.id === g.dealer && !dl) { dl = document.createElement('div'); dl.className = 'tag-dealer'; dl.title = 'Dealer'; dl.textContent = '🎩'; el.querySelector('.avatar-wrap').appendChild(dl); }
    if (p.id !== g.dealer && dl) dl.remove();
    renderMiniHand(p.id, count);
  }

  // ---- deck & pile
  const deck = $('#deck');
  if (!deck.children.length) for (let i = 0; i < 3; i++) { const b = backEl(); b.style.transform = `translate(${-i * 2}px, ${-i * 3}px)`; deck.appendChild(b); }
  $('#deckCount').textContent = g.deckCount + ' left';
  const noMove = myTurn && g.phase === 'playing' && g.drawnCardId === null && (g.playable.length === 0 || g.pendingDraw > 0);
  deck.classList.toggle('glow', !dealing && noMove);
  const pile = $('#pile');
  pile.innerHTML = '';
  if (!dealing) g.pile.forEach((c, i) => pile.appendChild(pileCard(c, i === g.pile.length - 1 ? g.currentColor : null)));
  setRingColor(dealing ? null : g.currentColor);
  $('#dirRing').classList.toggle('ccw', g.direction === -1);
  let sb = $('.stack-badge');
  if (g.pendingDraw > 0 && !dealing) {
    if (!sb) { sb = document.createElement('div'); sb.className = 'stack-badge'; $('.pile-wrap').appendChild(sb); }
    sb.textContent = '+' + g.pendingDraw;
  } else if (sb) sb.remove();

  // ---- hand
  renderHand(g, dealing);
  renderHint(g, dealing);

  // ---- buttons
  const iAmVuln = g.unoVulnerable === me;
  const uno = $('#btnUno');
  uno.disabled = dealing || !(g.canCallUno || iAmVuln);
  uno.classList.toggle('hot', !uno.disabled);
  const catchBtn = $('#btnCatch');
  if (g.unoVulnerable && !iAmVuln && !dealing) {
    catchBtn.classList.remove('hidden');
    catchBtn.textContent = `🚨 Catch ${member(g.unoVulnerable).name}!`;
  } else catchBtn.classList.add('hidden');
  $('#btnPass').classList.toggle('hidden', !(myTurn && g.drawnCardId !== null));
  const drawBtn = $('#btnDraw');
  const canDraw = myTurn && g.phase === 'playing' && g.drawnCardId === null && !dealing;
  drawBtn.classList.toggle('hidden', !canDraw);
  drawBtn.textContent = g.pendingDraw > 0 ? `😩 Draw ${g.pendingDraw}` : '🃏 Draw';

  // ---- decisions
  const dec = $('#decision');
  if (!dealing && myTurn && g.phase === 'wild4Decision') {
    const from = member(g.wild4From);
    const canStack = g.playable.length > 0;
    dec.innerHTML = `<div class="q">${esc(from.avatar)} ${esc(from.name)} hit you with a <span style="color:var(--red)">+4</span>! (total +${g.pendingDraw})</div>
      <div style="font-size:13px;color:#7a6fa3;max-width:380px">Challenge: if they had a card of the old color, <b>they</b> draw 4. If not, you draw ${g.pendingDraw + 2}!${canStack ? '<br>…or tap your own +4 to stack it!' : ''}</div>
      <div class="row"><button class="btn purple" id="decChallenge">🕵️ Challenge</button><button class="btn red" id="decAccept">😩 Draw ${g.pendingDraw}</button></div>`;
    dec.classList.remove('hidden');
    $('#decChallenge').onclick = () => { Sound.play('click'); send({ t: 'challenge' }); dec.classList.add('hidden'); };
    $('#decAccept').onclick = () => { Sound.play('click'); send({ t: 'accept' }); dec.classList.add('hidden'); };
  } else dec.classList.add('hidden');

  const mkind = $('#modal').dataset.kind;
  if (mkind === 'firstColor' && !(myTurn && g.phase === 'firstColor')) closeModal();
  if ((mkind === 'color' || mkind === 'target') && S.picking !== null && !g.playable.includes(S.picking)) { S.picking = null; closeModal(); }
  if (!dealing && myTurn && g.phase === 'firstColor' && $('#modal').dataset.kind !== 'firstColor') {
    pickColor(false, 'The first card is Wild! Pick a color', 'firstColor').then(c => c && send({ t: 'color', color: c }));
  }

  // ---- results
  if (g.phase === 'roundOver' || g.phase === 'gameOver') {
    const key = g.round + g.phase;
    if (S.resultKey !== key) { S.resultKey = key; showResults(room); }
    else if ($('#modal').dataset.kind === 'results') showResults(room, true);
  } else if ($('#modal').dataset.kind === 'results') closeModal();

  // ---- your turn ping
  if (!dealing && myTurn && S.prevCurrent !== me && ['playing', 'wild4Decision', 'firstColor'].includes(g.phase)) {
    Sound.play('turn');
    floatText('Your turn!', $('#hand'), '#ffd84d', -40);
    if (document.hidden) flashTitle();
  }
  S.prevCurrent = dealing ? null : g.current;
  S.busy = false;
}

function renderMiniHand(pid, count) {
  const el = S.seatEls[pid];
  const mh = el && el.querySelector('.mini-hand');
  if (!mh) return;
  const seats = $('#seats');
  const want = Math.min(count, seats.classList.contains('packed') ? 4 : seats.classList.contains('crowded') ? 7 : 12);
  while (mh.children.length > want) mh.lastChild.remove();
  while (mh.children.length < want) mh.appendChild(backEl());
}
function setCount(pid, n) {
  S.dispCount[pid] = Math.max(0, n);
  const el = S.seatEls[pid];
  if (!el) return;
  const b = el.querySelector('.meta b');
  if (b) b.textContent = S.dispCount[pid];
  renderMiniHand(pid, S.dispCount[pid]);
}
function pileCard(c, chosenColor) {
  const el = cardEl(c);
  el.style.transform = `rotate(${cardRot(c.id)}deg)`;
  if (c.color === 'wild' && chosenColor) { el.classList.add('wild-picked'); el.style.setProperty('--pick', cssColor(chosenColor)); }
  return el;
}
function pileAdd(c, color) {
  const pile = $('#pile');
  pile.querySelectorAll('.wild-picked').forEach(x => x.classList.remove('wild-picked'));
  pile.appendChild(pileCard(c, color));
  while (pile.children.length > 6) pile.firstChild.remove();
  setRingColor(color);
}
function setRingColor(col) {
  const c = col ? cssColor(col) : 'rgba(255,255,255,.6)';
  $('#colorRing').style.color = c;
  $('#dirRing').style.color = col ? c : '#fff';
}

function sortCards(cards) {
  const co = { red: 0, yellow: 1, green: 2, blue: 3, wild: 4 };
  const vo = v => (/^\d$/.test(v) ? Number(v) : { skip: 10, reverse: 11, draw2: 12, wild: 13, wild4: 14 }[v]);
  return cards.slice().sort((a, b) => co[a.color] - co[b.color] || vo(a.value) - vo(b.value));
}

function renderHand(g, dealing) {
  const hand = $('#hand');
  const cards = dealing ? [] : (prefs.sort ? sortCards(g.hand) : g.hand);
  const ok = new Set(g.playable);
  const myTurn = g.current === S.me && ['playing', 'wild4Decision'].includes(g.phase);
  hand.classList.toggle('my-turn', myTurn);
  hand.classList.toggle('waiting', !myTurn);
  const keep = new Set(cards.map(c => c.id));
  for (const [id, el] of S.handEls) if (!keep.has(id)) { el.remove(); S.handEls.delete(id); }
  const fresh = S.handEls.size === 0;
  cards.forEach((c, k) => {
    let el = S.handEls.get(c.id);
    if (!el) {
      el = cardEl(c);
      el.classList.add('enter');
      el.style.animationDelay = fresh ? (k * 45) + 'ms' : '0ms';
      el.addEventListener('animationend', () => el.classList.remove('enter'), { once: true });
      el.addEventListener('click', () => onCardClick(c, el));
      el.addEventListener('mouseenter', () => Sound.play('hover'));
      S.handEls.set(c.id, el);
    }
    el.classList.toggle('ok', ok.has(c.id));
    el.classList.toggle('no', !ok.has(c.id));
    let f = el.querySelector('.finger');
    const sug = prefs.suggest && prefs.hints && myTurn && g.suggest === c.id;
    if (sug && !f) { f = document.createElement('div'); f.className = 'finger'; f.textContent = '👇'; el.appendChild(f); }
    if (!sug && f) f.remove();
    hand.appendChild(el); // keeps DOM order = visual order
  });
  layoutHand();
}
function layoutHand() {
  const hand = $('#hand');
  const els = [...hand.children];
  const n = els.length;
  if (!n) return;
  const W = hand.clientWidth;
  const cw = els[0].offsetWidth || 80;
  // flatter fan on narrow screens, and leave room for the outer cards leaning out so none go off-screen
  const rotStep = Math.min(3.5, 34 / n) * (W < 520 ? 0.55 : 1);
  const spill = Math.sin(rotStep * (n - 1) / 2 * Math.PI / 180) * cw * 1.5 * 1.2;
  const step = n > 1 ? Math.max(4, Math.min(cw * 0.7, (W - cw - 2 * spill) / (n - 1))) : 0;
  const start = -step * (n - 1) / 2;
  const mid = (n - 1) / 2;
  els.forEach((el, k) => {
    const rel = k - mid;
    el.style.setProperty('--x', (start + k * step) + 'px');
    el.style.setProperty('--y', (rel * rel * Math.min(3, 70 / (n * n))) + 'px');
    el.style.setProperty('--r', (rel * rotStep) + 'deg');
    el.style.zIndex = k + 1;
  });
}
window.addEventListener('resize', layoutHand);

function renderHint(g, dealing) {
  const hint = $('#hint');
  const active = ['playing', 'firstColor', 'wild4Decision'].includes(g.phase);
  if (dealing || !active || !prefs.hints) { hint.classList.add('hidden'); return; }
  const top = g.top;
  const col = g.currentColor;
  const val = top.color !== 'wild' ? miniCard(top) : '<span class="mini wild">★</span> Wild';
  const needs = col ? `${chip(col)} or ${val}` : 'any card';
  let html, mine = g.current === S.me;
  if (mine) {
    if (g.phase === 'firstColor') html = '🎨 Pick a color for the first card';
    else if (g.phase === 'wild4Decision') html = `😱 +${g.pendingDraw} incoming! Challenge or draw`;
    else if (g.pendingDraw > 0) html = `🔥 Stack ${g.pendingType === 'draw2' ? '+2 or +4' : '+4'} — or draw ${g.pendingDraw}`;
    else if (g.drawnCardId !== null) html = '✨ You drew a match! Play it or keep it';
    else if (g.playable.length) html = `Play ${needs} 👇`;
    else html = `No ${needs} 😬 — tap the deck!`;
  } else {
    const m = member(g.current);
    html = `${esc(m.avatar)} ${esc(m.name)} needs ${needs}`;
  }
  hint.innerHTML = html;
  hint.className = mine ? 'mine' : 'wait';
}

// ============================================================ player input
function onCardClick(c, el) {
  Sound.init();
  const g = S.game;
  if (!g || S.busy) return;
  if (!g.playable.includes(c.id)) {
    el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope');
    Sound.play('error');
    const top = g.top;
    if (g.current !== S.me) toast('Wait for your turn ⏳');
    else if (g.phase === 'wild4Decision') toast('Challenge or draw — or stack a +4');
    else if (g.drawnCardId !== null) toast('You can only play the card you just drew');
    else if (g.pendingDraw > 0) toast(`Stack a ${g.pendingType === 'draw2' ? '+2 / +4' : '+4'} or draw ${g.pendingDraw}`);
    else toast(`Doesn't match! Need ${CNAME[g.currentColor] || 'a'} or ${top.color === 'wild' ? 'a Wild' : label(top.value).length > 4 ? top.value : label(top.value)}`);
    return;
  }
  const go = (color, target) => { S.picking = null; S.busy = true; send({ t: 'play', cardId: c.id, color, target }); setTimeout(() => { S.busy = false; }, 2500); };
  const needTarget = c.value === '7' && S.room.settings.sevenO && g.hand.length > 1 && g.players.length > 2;
  const after = color => (needTarget ? pickTarget().then(t => (t ? go(color, t) : (S.picking = null))) : go(color));
  if (c.color === 'wild' || needTarget) S.picking = c.id;
  if (c.color === 'wild') pickColor(true).then(col => (col ? after(col) : (S.picking = null)));
  else after();
}
function doDraw() {
  Sound.init();
  const g = S.game;
  if (!g || S.busy) return;
  if (g.current !== S.me) { toast('Not your turn yet ⏳'); Sound.play('error'); return; }
  if (g.phase === 'wild4Decision') { send({ t: 'accept' }); return; }
  if (g.drawnCardId !== null) { toast('Play the card you drew, or pass'); return; }
  if (g.playable.length && g.pendingDraw === 0 && prefs.hints) floatText('You had a match! 😉', $('#deck'), '#fff', -20);
  S.busy = true;
  send({ t: 'draw' });
  setTimeout(() => { S.busy = false; }, 2500);
}
function doUno() { Sound.init(); if (!$('#btnUno').disabled) send({ t: 'uno' }); }
function doPass() { const g = S.game; if (g && g.drawnCardId !== null) send({ t: 'pass' }); }

$('#deck').onclick = doDraw;
$('#btnDraw').onclick = doDraw;
$('#btnUno').onclick = doUno;
$('#btnPass').onclick = () => { Sound.play('click'); doPass(); };
$('#btnCatch').onclick = () => { const g = S.game; if (g && g.unoVulnerable) send({ t: 'catch', target: g.unoVulnerable }); };

document.addEventListener('keydown', e => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl+C / Ctrl+D / Ctrl+P must not catch / draw / pass
  const modalOpen = !$('#modal').classList.contains('hidden');
  if (e.key === 'Escape') { if (modalOpen && $('#modal').dataset.closable === '1') closeModal(); else closeChat(); return; }
  if (modalOpen || document.body.dataset.screen !== 'game') return;
  const k = e.key.toLowerCase();
  if (k === 'd') doDraw();
  else if (k === 'u') doUno();
  else if (k === 'p') doPass();
  else if (k === 'c') $('#btnCatch').click();
  else if (k === 'enter') { openChat(); $('#chatInput').focus(); e.preventDefault(); }
});

// ============================================================ modals
function openModal(html, kind = '', closable = true) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-box panel">${closable ? '<button class="icon-btn modal-close" data-close>✖</button>' : ''}${html}</div>`;
  m.dataset.kind = kind;
  m.dataset.closable = closable ? '1' : '';
  m.classList.remove('hidden');
  if (closable && document.body.dataset.screen === 'home') armBackGuard(); // back closes the popup
  m.onclick = e => { if (closable && (e.target === m || e.target.closest('[data-close]'))) { Sound.play('click'); closeModal(); } };
  return m.firstChild;
}
function closeModal() {
  const m = $('#modal');
  if (m._resolve) { m._resolve(null); m._resolve = null; }
  const wasOpen = !m.classList.contains('hidden');
  m.classList.add('hidden'); m.innerHTML = ''; m.dataset.kind = ''; m.dataset.closable = '';
  if (wasOpen && document.body.dataset.screen === 'home') dropBackGuard();
}
function pickColor(cancelable = true, title = 'Pick a color! 🎨', kind = 'color') {
  return new Promise(res => {
    const box = openModal(`<h2>${title}</h2><div class="color-wheel">${['red', 'blue', 'yellow', 'green'].map(c => `<button data-c="${c}">${CNAME[c]}</button>`).join('')}</div>
      ${cancelable ? '<div style="text-align:center;margin-top:16px"><button class="btn ghost small" data-close>Cancel</button></div>' : ''}`, kind, cancelable);
    $('#modal')._resolve = res;
    box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { Sound.play('color'); $('#modal')._resolve = null; closeModal(); res(b.dataset.c); });
  });
}
function pickTarget() {
  return new Promise(res => {
    const g = S.game;
    const opts = g.players.filter(p => p.id !== S.me).map(p => {
      const m = member(p.id);
      return `<button class="btn ghost" data-p="${esc(p.id)}" style="width:100%;margin-bottom:8px;text-align:left">${esc(m.avatar)} ${esc(m.name)} — 🃏 ${p.count} cards</button>`;
    }).join('');
    const box = openModal(`<h2>Swap hands with… 🔄</h2>${opts}`, 'target');
    $('#modal')._resolve = res;
    box.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { Sound.play('click'); $('#modal')._resolve = null; closeModal(); res(b.dataset.p); });
  });
}

function showResults(room, refresh) {
  const g = room.game;
  const rr = g.roundResult;
  if (!rr) return;
  const isHost = room.hostId === S.me;
  const over = g.phase === 'gameOver';
  const target = room.settings.scoreTarget;
  const w = member(rr.winnerId);
  const champ = over ? member(rr.champion) : null;
  const rows = g.players.slice().sort((a, b) => b.score - a.score).map(p => {
    const m = member(p.id);
    const hand = rr.hands.find(h => h.id === p.id) || { cards: [], pts: 0 };
    const pct = target ? Math.min(100, p.score / target * 100) : (p.id === rr.winnerId ? 100 : 0);
    return `<tr class="${p.id === (over ? rr.champion : rr.winnerId) ? 'win' : ''}"><td>${esc(m.avatar)}</td><td>
      <b>${esc(p.id === S.me ? 'You' : m.name)}</b> ${p.id === rr.winnerId ? `<span style="color:var(--green-d)">+${rr.points}</span>` : `<span style="color:#9b91c4;font-size:13px">${hand.cards.length} card${hand.cards.length === 1 ? '' : 's'} left (${hand.pts} pts)</span>`}
      <div class="left-cards">${hand.cards.slice(0, 20).map(miniCard).join('')}</div>
      ${target ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}</td><td>${p.score}</td></tr>`;
  }).join('');
  const html = over
    ? `<div class="winner-big">🏆</div><h2>${esc(champ.avatar)} ${esc(rr.champion === S.me ? 'You are the champion!' : champ.name + ' is the champion!')}</h2>`
    : `<div class="winner-big">${esc(w.avatar)}</div><h2>${esc(rr.winnerId === S.me ? 'You won the round!' : w.name + ' wins the round!')}</h2>`;
  const btns = over
    ? (isHost ? `<button class="btn green" id="resAgain">🔁 Play again</button><button class="btn blue" id="resLobby">🏠 Lobby</button>` : '<div style="color:#7a6fa3;font-weight:600">Waiting for the host…</div>') + '<button class="btn ghost" id="resLeave">🚪 Leave</button>'
    : (isHost ? '<button class="btn green" id="resNext">▶ Next round</button>' : '<div style="color:#7a6fa3;font-weight:600">Next round starts soon…</div>');
  const box = openModal(`${html}<div style="text-align:center;margin:-6px 0 8px;color:#7a6fa3;font-weight:600">${over ? '' : `Round ${g.round} · +${rr.points} points`}${target ? ` · first to ${target}` : ''}</div>
    <table class="score-table">${rows}</table><div class="row" style="justify-content:center;margin-top:12px;flex-wrap:wrap">${btns}</div>`, 'results', false);
  const b = id => box.querySelector('#' + id);
  if (b('resNext')) b('resNext').onclick = () => { Sound.play('click'); send({ t: 'nextRound' }); };
  if (b('resAgain')) b('resAgain').onclick = () => { Sound.play('click'); closeModal(); send({ t: 'start' }); };
  if (b('resLobby')) b('resLobby').onclick = () => { Sound.play('click'); send({ t: 'lobby' }); };
  if (b('resLeave')) b('resLeave').onclick = () => { Sound.play('click'); closeModal(); send({ t: 'leave' }); };
  if (!refresh && over) { confetti(); }
}

function showScores() {
  const room = S.room;
  if (!room || !room.game) return;
  const st = room.settings;
  const rows = room.game.players.slice().sort((a, b) => b.score - a.score).map((p, i) => {
    const m = member(p.id);
    return `<tr><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td>${esc(m.avatar)} <b>${esc(p.id === S.me ? 'You' : m.name)}</b>${st.scoreTarget ? `<div class="bar"><i style="width:${Math.min(100, p.score / st.scoreTarget * 100)}%"></i></div>` : ''}</td><td>${p.score}</td></tr>`;
  }).join('');
  const rules = [st.stacking && 'Stacking', st.sevenO && 'Seven-O', st.jumpIn && 'Jump-In', st.drawToMatch && 'Draw until match'].filter(Boolean);
  openModal(`<h2>🏆 Scoreboard</h2><table class="score-table">${rows}</table>
    <p style="text-align:center;color:#7a6fa3;font-weight:600">${st.scoreTarget ? `First to ${st.scoreTarget} points wins` : 'Single round'} · House rules: ${rules.length ? rules.join(', ') : 'none (official)'}</p>`, 'scores');
}

function showRules() {
  openModal(`<h2>📖 How to play</h2><div class="rules">
    <p><b>Goal:</b> be the first to get rid of all your cards. Win points from everyone else's leftover cards!</p>
    <h3>Your turn</h3><ul>
      <li>Match the top card by <b>color</b>, <b>number</b> or <b>symbol</b>. The bubble above the pile shows what you need, and playable cards glow ✨</li>
      <li>Wild cards can be played on anything — then pick the new color.</li>
      <li>No match? Tap the deck to draw one. If it matches you may play it right away, or keep it.</li></ul>
    <h3>Action cards</h3><ul>
      <li>⊘ <b>Skip</b> — next player loses their turn.</li>
      <li>⇄ <b>Reverse</b> — switch direction (in 2-player it works like Skip).</li>
      <li><b>+2</b> — next player draws 2 and loses their turn.</li>
      <li>★ <b>Wild</b> — choose the color.</li>
      <li><b>+4 Wild</b> — next player draws 4 and loses their turn. Only allowed if you have no card of the current color! The victim may <b>challenge</b>: if you cheated you draw 4, otherwise they draw 6.</li></ul>
    <h3>UNO!</h3><ul><li>When you play your second-to-last card, hit the big <b>UNO!</b> button (or press U). If someone catches you first, you draw 2 cards! 🚨</li></ul>
    <h3>Scoring</h3><ul><li>Numbers = face value · Skip/Reverse/+2 = 20 · Wilds = 50. First to the target score wins the match.</li></ul>
    <h3>Big tables</h3><ul><li>Rooms hold 2 to 10 players. With 7 or more, two decks are shuffled together so nobody runs out.</li></ul>
    <h3>House rules (optional)</h3><ul>
      <li><b>Stacking</b> — answer a +2 with a +2/+4 to pass the penalty on.</li>
      <li><b>Seven-O</b> — playing a 7 swaps hands with a player, a 0 rotates all hands.</li>
      <li><b>Jump-In</b> — play an identical card (same color & number) even when it's not your turn!</li>
      <li><b>Draw until match</b> — keep drawing until you get a playable card.</li></ul>
    <h3>Shortcuts</h3><ul><li><b>D</b> draw · <b>U</b> UNO · <b>P</b> pass · <b>C</b> catch · <b>Enter</b> chat</li></ul>
  </div>`, 'rules');
}

function themePickerHtml() {
  const sample = [{ id: 9001, color: 'red', value: '7' }, { id: 9002, color: 'blue', value: 'skip' }, { id: 9003, color: 'wild', value: 'wild4' }];
  const bgs = BG_THEMES.map(t => `<button class="theme-tile${t.id === prefs.bg ? ' sel' : ''}" data-theme-bg="${t.id}">
      <span class="sw sw-${t.id}"><i>${t.decor[0]}</i></span><span class="tn">${t.name}</span></button>`).join('');
  const cards = CARD_THEMES.map(t => `<button class="theme-tile${t.id === prefs.cards ? ' sel' : ''}" data-theme-cards="${t.id}">
      <span class="theme-pick">${sample.map(c => cardEl(c, t.id).outerHTML).join('')}${backEl(t.id).outerHTML}</span><span class="tn">${t.name}</span></button>`).join('');
  return `<div class="lbl" style="margin:4px 0 8px">🎨 Background</div><div class="theme-grid">${bgs}</div>
    <div class="lbl" style="margin:14px 0 8px">🃏 Cards</div><div class="theme-grid cards">${cards}</div>`;
}

function showSettings() {
  const p = Sound.prefs;
  const box = openModal(`<h2>⚙️ Settings</h2>${themePickerHtml()}<div class="lbl" style="margin:16px 0 8px">🔊 Sound & play</div><div class="settings-list">
    <div class="set-row"><div><div class="t">🎵 Music</div></div><button class="switch ${p.musicOn ? 'on' : ''}" data-k="musicOn"></button></div>
    <div class="set-row"><input type="range" class="slider" min="0" max="1" step="0.05" value="${p.music}" data-v="music"></div>
    <div class="set-row"><div><div class="t">🔊 Sound effects</div></div><button class="switch ${p.sfxOn ? 'on' : ''}" data-k="sfxOn"></button></div>
    <div class="set-row"><input type="range" class="slider" min="0" max="1" step="0.05" value="${p.sfx}" data-v="sfx"></div>
    <div class="set-row"><div><div class="t">💡 Hints</div><div class="d">Show which card you need</div></div><button class="switch ${prefs.hints ? 'on' : ''}" data-p="hints"></button></div>
    <div class="set-row"><div><div class="t">👇 Suggest best card</div><div class="d">A finger points at a good move</div></div><button class="switch ${prefs.suggest ? 'on' : ''}" data-p="suggest"></button></div>
    <div class="set-row"><div><div class="t">🔀 Auto-sort hand</div></div><button class="switch ${prefs.sort ? 'on' : ''}" data-p="sort"></button></div>
    <div class="set-row"><div><div class="t">⚡ Fast animations</div></div><button class="switch ${prefs.fast ? 'on' : ''}" data-p="fast"></button></div>
  </div>`, 'settings');
  box.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    Sound.init();
    const k = b.dataset.k; const on = !Sound.prefs[k];
    k === 'musicOn' ? Sound.setMusic(on) : Sound.setSfx(on);
    b.classList.toggle('on', on); syncSoundButtons(); Sound.play('click');
  });
  box.querySelectorAll('[data-v]').forEach(r => r.oninput = () => { Sound.init(); Sound.setVolume(r.dataset.v, Number(r.value)); });
  box.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const k = b.dataset.p; prefs[k] = !prefs[k]; store('wp_prefs', prefs);
    b.classList.toggle('on', prefs[k]); Sound.play('click');
    if (S.room && S.room.game) renderGame(S.room);
  });
  const pickTheme = (attr, key) => box.querySelectorAll(`[data-theme-${attr}]`).forEach(b => b.onclick = () => {
    Sound.init(); Sound.play('pop');
    prefs[key] = b.dataset['theme' + attr[0].toUpperCase() + attr.slice(1)]; store('wp_prefs', prefs);
    box.querySelectorAll(`[data-theme-${attr}]`).forEach(x => x.classList.toggle('sel', x === b));
    applyTheme();
  });
  pickTheme('bg', 'bg');
  pickTheme('cards', 'cards');
}
function syncSoundButtons() {
  $('#btnMusic').classList.toggle('off', !Sound.prefs.musicOn);
  $('#btnSfx').classList.toggle('off', !Sound.prefs.sfxOn);
  $('#btnSfx').textContent = Sound.prefs.sfxOn ? '🔊' : '🔇';
}

function renderRoomList(list) {
  const body = list.length ? list.map(r => {
    const rules = [r.settings.stacking && 'Stacking', r.settings.sevenO && '7-0', r.settings.jumpIn && 'Jump-In'].filter(Boolean).join(' · ') || 'Classic rules';
    return `<div class="room-row"><div class="code">${esc(r.code)}</div><div class="info"><b>${esc(r.host || '?')}'s party</b><br>👥 ${r.count}/${r.max} · ${esc(rules)}</div><button class="btn small green" data-j="${esc(r.code)}">Join</button></div>`;
  }).join('') : '<p style="text-align:center;color:#7a6fa3;font-weight:600">No open rooms right now 😴<br>Create one and invite friends!</p>';
  const box = openModal(`<h2>🌍 Open rooms</h2>${body}<div style="text-align:center;margin-top:10px"><button class="btn ghost small" id="refreshRooms">🔄 Refresh</button></div>`, 'rooms');
  box.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { Sound.play('click'); closeModal(); send({ t: 'join', code: b.dataset.j }); });
  box.querySelector('#refreshRooms').onclick = () => send({ t: 'list' });
}

// ============================================================ effects
const fxLayer = $('#fx');
function center(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function seatPoint(pid) {
  if (pid === S.me) { const r = $('#hand').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - r.height * 0.4 }; }
  const el = S.seatEls[pid];
  return el ? center(el.querySelector('.avatar-wrap')) : { x: innerWidth / 2, y: 60 };
}
function fly(card, from, to, o = {}) {
  const el = card ? cardEl(card) : backEl();
  fxLayer.appendChild(el);
  const w = el.offsetWidth, hh = el.offsetHeight;
  const x0 = from.x - w / 2, y0 = from.y - hh / 2, x1 = to.x - w / 2, y1 = to.y - hh / 2;
  const r0 = o.r0 || 0, r1 = o.r1 || 0, s0 = o.s0 ?? 1, s1 = o.s1 ?? 1;
  const a = el.animate([
    { transform: `translate(${x0}px,${y0}px) rotate(${r0}deg) scale(${s0})`, opacity: o.fadeIn ? 0 : 1 },
    { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - (o.arc ?? 50)}px) rotate(${(r0 + r1) / 2 + (o.spin || 0)}deg) scale(${Math.max(s0, s1) * 1.15})`, opacity: 1, offset: 0.5 },
    { transform: `translate(${x1}px,${y1}px) rotate(${r1}deg) scale(${s1})`, opacity: 1 },
  ], { duration: o.dur || 420, delay: o.delay || 0, easing: 'cubic-bezier(.35,.6,.35,1)', fill: 'both' });
  return a.finished.then(() => el.remove(), () => el.remove());
}
function floatText(text, anchor, color = '#fff', dy = 0, big = false) {
  const p = anchor && anchor.getBoundingClientRect ? center(anchor) : (anchor || { x: innerWidth / 2, y: innerHeight / 2 });
  const el = document.createElement('div');
  el.className = 'float-text';
  el.textContent = text;
  el.style.color = color;
  if (big) el.style.fontSize = 'clamp(40px, 9vmin, 90px)';
  fxLayer.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  const x = Math.max(4, Math.min(innerWidth - w - 4, p.x - w / 2)), y = p.y - h / 2 + dy;
  el.animate([
    { transform: `translate(${x}px,${y + 20}px) scale(.3)`, opacity: 0 },
    { transform: `translate(${x}px,${y}px) scale(1.15)`, opacity: 1, offset: 0.2 },
    { transform: `translate(${x}px,${y - 10}px) scale(1)`, opacity: 1, offset: 0.7 },
    { transform: `translate(${x}px,${y - 50}px) scale(.9)`, opacity: 0 },
  ], { duration: 1400, easing: 'ease-out' }).finished.then(() => el.remove());
}
function banner(html, color = '#fff', dur = 1100) {
  const el = document.createElement('div');
  el.className = 'banner';
  el.innerHTML = html;
  el.style.color = color;
  fxLayer.appendChild(el);
  return el.animate([
    { transform: 'translate(-50%,-50%) scale(.2) rotate(-12deg)', opacity: 0 },
    { transform: 'translate(-50%,-50%) scale(1.15) rotate(3deg)', opacity: 1, offset: 0.2 },
    { transform: 'translate(-50%,-50%) scale(1) rotate(-2deg)', opacity: 1, offset: 0.75 },
    { transform: 'translate(-50%,-60%) scale(1.3)', opacity: 0 },
  ], { duration: dur, easing: 'ease-out' }).finished.then(() => el.remove());
}
function burst(color, anchor) {
  const p = center(anchor || $('#pile'));
  for (let i = 0; i < 3; i++) {
    const el = document.createElement('div');
    el.className = 'burst';
    el.style.color = cssColor(color);
    fxLayer.appendChild(el);
    el.animate([
      { left: p.x + 'px', top: p.y + 'px', width: '0px', height: '0px', opacity: 1, transform: 'translate(-50%,-50%)' },
      { left: p.x + 'px', top: p.y + 'px', width: '420px', height: '420px', opacity: 0, transform: 'translate(-50%,-50%)' },
    ], { duration: 800, delay: i * 120, easing: 'ease-out', fill: 'both' }).finished.then(() => el.remove());
  }
}
function shakeSeat(pid) {
  const el = pid === S.me ? $('#hand') : S.seatEls[pid];
  if (!el) return;
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 600);
}
function shakeTable() { const t = $('#table'); t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); setTimeout(() => t.classList.remove('shake'), 500); }
function confetti() {
  const cols = ['#ff4d5a', '#ffcb2f', '#35cf72', '#3a8dff', '#9b5cff', '#fff'];
  for (let i = 0; i < 140; i++) {
    const el = document.createElement('div');
    el.className = 'confetti';
    el.style.background = cols[i % cols.length];
    el.style.left = Math.random() * 100 + 'vw';
    document.body.appendChild(el);
    const drift = (Math.random() - 0.5) * 300;
    el.animate([
      { transform: 'translate(0,0) rotate(0)' },
      { transform: `translate(${drift}px, ${innerHeight + 40}px) rotate(${Math.random() * 1080}deg)` },
    ], { duration: 2200 + Math.random() * 2200, delay: Math.random() * 900, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'both' }).finished.then(() => el.remove());
  }
}
function showEmote(pid, emoji) {
  Sound.play('emote');
  const p = S.room && S.room.status === 'game' ? seatPoint(pid) : { x: innerWidth / 2, y: innerHeight * 0.7 };
  for (let i = 0; i < 3; i++) {
    const el = document.createElement('div');
    el.className = 'emote-fly';
    el.textContent = emoji;
    fxLayer.appendChild(el);
    const dx = (Math.random() - 0.5) * 90;
    el.animate([
      { transform: `translate(${p.x - 23}px,${p.y - 23}px) scale(.3)`, opacity: 0 },
      { transform: `translate(${p.x - 23 + dx / 2}px,${p.y - 80}px) scale(1.3)`, opacity: 1, offset: 0.3 },
      { transform: `translate(${p.x - 23 + dx}px,${p.y - 190}px) scale(1) rotate(${dx / 3}deg)`, opacity: 0 },
    ], { duration: 1600, delay: i * 140, easing: 'ease-out', fill: 'both' }).finished.then(() => el.remove());
  }
}
function seatBubble(pid, text) {
  const el = S.seatEls[pid];
  if (!el || document.body.dataset.screen !== 'game') return;
  const old = el.querySelector('.bubble');
  if (old) old.remove();
  const b = document.createElement('div');
  b.className = 'bubble';
  b.textContent = text;
  el.appendChild(b);
  setTimeout(() => b.remove(), 3800);
}
let toastTimer;
function toast(text, html) {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  if (html) el.innerHTML = html; else el.textContent = text;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), html ? 4000 : 2300);
}
let titleTimer;
function flashTitle() {
  clearInterval(titleTimer);
  let on = false;
  titleTimer = setInterval(() => { document.title = (on = !on) ? '🔔 Your turn!' : 'Wild Party'; if (!document.hidden) { clearInterval(titleTimer); document.title = 'Wild Party — online card game'; } }, 900);
}

// ============================================================ event animations
async function playEvents(events, room) {
  if (!events.length || !room.game) return;
  const D = (Q.length > 1 || prefs.fast) ? 0.5 : 1;
  const T = ms => sleep(ms * D);
  const me = S.me;
  const name = id => (id === me ? 'You' : member(id).name);
  const deal = events.find(e => e.k === 'deal');
  if (deal) {
    closeModal();
    S.room = room;
    showScreen('game'); // deal on the table, not over the lobby
    Sound.setMode('game');
    renderGame(room, { dealing: true });
    S.handEls.forEach(el => el.remove()); S.handEls.clear();
    Sound.play('shuffle');
    banner(`Round ${room.game.round}<small>Shuffle up & deal! 🃏</small>`, '#ffd84d', 1300);
    await T(700);
    const deckP = center($('#deck'));
    const jobs = [];
    const stagger = Math.min(42, 1300 / (7 * deal.order.length)); // big tables deal faster
    let k = 0;
    for (let r = 0; r < 7; r++) {
      for (const pid of deal.order) {
        const delay = k * stagger * D;
        const to = seatPoint(pid);
        jobs.push(fly(null, deckP, to, { dur: 300 * D, delay, s1: pid === me ? 1 : 0.45, arc: 20, spin: 90 }).then(() => { setCount(pid, (S.dispCount[pid] || 0) + 1); }));
        setTimeout(() => Sound.play('deal'), delay);
        k++;
      }
    }
    await Promise.all(jobs);
  }

  for (const e of events) {
    switch (e.k) {
      case 'flip':
        Sound.play('card');
        await fly(e.card, center($('#deck')), center($('#pile')), { dur: 450 * D, r1: cardRot(e.card.id), spin: 180 });
        pileAdd(e.card, e.card.color === 'wild' ? null : e.card.color);
        if (e.card.color === 'wild') floatText('Wild start! 🎨', $('#pile'), '#fff', -80);
        break;
      case 'play': {
        let from;
        if (e.pid === me) {
          const el = S.handEls.get(e.card.id);
          from = el ? center(el) : seatPoint(me);
          if (el) el.style.visibility = 'hidden';
        } else from = seatPoint(e.pid);
        Sound.play('card');
        await fly(e.card, from, center($('#pile')), { dur: 430 * D, r0: e.pid === me ? 0 : 180, r1: cardRot(e.card.id), s0: e.pid === me ? 1 : 0.5, arc: 70 });
        pileAdd(e.card, e.color);
        if (e.pid !== me) setCount(e.pid, (S.dispCount[e.pid] || 1) - 1);
        const v = e.card.value;
        if (v === 'wild') { Sound.play('wild'); burst(e.color); floatText(CNAME[e.color] + '!', $('#pile'), cssColor(e.color), -90); await T(450); }
        else if (v === 'wild4') { Sound.play('plus4'); burst(e.color); shakeTable(); banner('+4', cssColor(e.color), 1000); await T(650); }
        else if (v === 'draw2') { Sound.play('plus2'); floatText('+2', $('#pile'), cssColor(e.card.color), -90, true); await T(350); }
        else await T(120);
        break;
      }
      case 'draw': {
        const n = Math.min(e.count, 10);
        const to = seatPoint(e.pid);
        const jobs = [];
        for (let i = 0; i < n; i++) {
          const card = e.pid === me && e.cards ? e.cards[i] : null;
          const delay = i * 110 * D;
          setTimeout(() => Sound.play('draw'), delay);
          jobs.push(fly(card, center($('#deck')), to, { dur: 380 * D, delay, s1: e.pid === me ? 1 : 0.45, arc: 30 }).then(() => { if (e.pid !== me) setCount(e.pid, (S.dispCount[e.pid] || 0) + 1); }));
        }
        if (e.reason === 'penalty' && e.count >= 2) { shakeSeat(e.pid); floatText(`+${e.count} 😵`, e.pid === me ? $('#hand') : S.seatEls[e.pid], '#ff4d5a', -30); }
        await Promise.all(jobs);
        await T(120);
        break;
      }
      case 'skip':
        if (e.silent) break;
        Sound.play('skip');
        floatText('⊘ SKIP!', e.pid === me ? $('#hand') : S.seatEls[e.pid], '#ff4d5a', -20, true);
        shakeSeat(e.pid);
        await T(700);
        break;
      case 'reverse': {
        Sound.play('reverse');
        const ring = $('#dirRing');
        ring.classList.toggle('ccw', e.dir === -1);
        ring.classList.add('flash');
        setTimeout(() => ring.classList.remove('flash'), 1400);
        banner('⇄ REVERSE!', '#3a8dff', 1000);
        await T(800);
        break;
      }
      case 'stack':
        floatText(`+${e.total} incoming!`, e.pid === me ? $('#hand') : S.seatEls[e.pid], '#ffcb2f', -40);
        await T(300);
        break;
      case 'uno':
        Sound.play('uno');
        floatText('UNO!', e.pid === me ? $('#hand') : S.seatEls[e.pid], '#ff4d5a', -50, true);
        seatBubble(e.pid, 'UNO!! 📣');
        await T(500);
        break;
      case 'caught':
        Sound.play('caught');
        banner(`🚨 CAUGHT!<small>${esc(name(e.by))} caught ${esc(name(e.target))} · +2</small>`, '#ff4d5a', 1300);
        shakeSeat(e.target);
        await T(900);
        break;
      case 'challenge':
        Sound.play('challenge');
        banner(e.success ? `🕵️ BUSTED!<small>${esc(name(e.target))} draws 4</small>` : `😬 Challenge failed<small>${esc(name(e.by))} draws 2 extra!</small>`, e.success ? '#35cf72' : '#ff4d5a', 1500);
        await T(1100);
        if (!e.success && e.by === me) Sound.play('lose');
        break;
      case 'reveal':
        if (e.cards) toast('', `🕵️ ${esc(name(e.pid))}'s hand:<div class="left-cards" style="justify-content:center;margin-top:6px">${e.cards.map(miniCard).join('')}</div>`);
        break;
      case 'jumpin':
        Sound.play('jump');
        banner(`⚡ JUMP IN!<small>${esc(name(e.pid))}</small>`, '#ffcb2f', 1000);
        await T(600);
        break;
      case 'swap': {
        Sound.play('reverse');
        const a = seatPoint(e.a), b = seatPoint(e.b);
        const jobs = [];
        for (let i = 0; i < 5; i++) {
          jobs.push(fly(null, a, b, { dur: 600 * D, delay: i * 60, s0: 0.5, s1: 0.5, arc: 80 }));
          jobs.push(fly(null, b, a, { dur: 600 * D, delay: i * 60, s0: 0.5, s1: 0.5, arc: -40 }));
        }
        banner(`🔄 SWAP!<small>${esc(name(e.a))} ⇄ ${esc(name(e.b))}</small>`, '#9b5cff', 1200);
        await Promise.all(jobs);
        break;
      }
      case 'rotate':
        Sound.play('reverse');
        $('#dirRing').classList.add('flash');
        setTimeout(() => $('#dirRing').classList.remove('flash'), 1400);
        banner('🌀 ROTATE HANDS!', '#9b5cff', 1200);
        await T(1000);
        break;
      case 'color':
        Sound.play('color');
        burst(e.color);
        setRingColor(e.color);
        floatText(CNAME[e.color] + '!', $('#pile'), cssColor(e.color), -90);
        await T(500);
        break;
      case 'timeout':
        floatText('⏰ Too slow!', e.pid === me ? $('#hand') : S.seatEls[e.pid], '#fff', -30);
        await T(300);
        break;
      case 'pass':
        floatText('Pass 👋', e.pid === me ? $('#hand') : S.seatEls[e.pid], '#fff', -30);
        await T(250);
        break;
      case 'reshuffle':
        Sound.play('shuffle');
        toast('♻️ Reshuffling the discard pile…');
        await T(500);
        break;
      case 'win': {
        const mine = e.pid === me;
        Sound.play(mine ? 'win' : 'lose');
        if (mine) confetti();
        await banner(`${mine ? '🎉 YOU WIN!' : '👑 ' + esc(name(e.pid)) + ' wins!'}<small>+${e.points} points</small>`, '#ffd84d', 2000);
        break;
      }
    }
  }
}

// turn timer ring
function tick() {
  requestAnimationFrame(tick);
  const g = S.game;
  if (!g || document.body.dataset.screen !== 'game') return;
  const total = (S.room.settings.turnTime || 30) * 1000;
  for (const [pid, el] of Object.entries(S.seatEls)) {
    const c = el.querySelector('.timer circle');
    if (!c) continue;
    const active = el.classList.contains('active') && g.deadline;
    if (!active) { c.style.strokeDashoffset = 289; continue; }
    const remain = g.deadline - (Date.now() + S.clockOffset);
    const frac = Math.max(0, Math.min(1, remain / total));
    c.style.strokeDashoffset = 289 * (1 - frac);
    el.querySelector('.timer').classList.toggle('low', remain < 6000);
    if (pid === S.me && remain < 6000 && remain > 0) {
      const sec = Math.ceil(remain / 1000);
      if (sec !== S.lastTick) { S.lastTick = sec; Sound.play('tick'); }
    }
  }
}
requestAnimationFrame(tick);

// ============================================================ chat
function addChat(msg, silent) {
  const list = $('#chatList');
  const d = document.createElement('div');
  if (msg.sys) { d.className = 'msg sys'; d.textContent = msg.text; }
  else {
    d.className = 'msg' + (msg.pid === S.me ? ' mine' : '');
    d.innerHTML = '<div class="av"></div><div class="body"><div class="who"></div><div class="tx"></div></div>';
    d.querySelector('.av').textContent = msg.avatar;
    d.querySelector('.who').textContent = msg.pid === S.me ? 'You' : msg.name;
    d.querySelector('.tx').textContent = msg.text;
    if (!silent) {
      seatBubble(msg.pid, msg.text);
      if (msg.pid !== S.me) Sound.play('chat');
    }
  }
  list.appendChild(d);
  while (list.children.length > 80) list.firstChild.remove();
  list.scrollTop = list.scrollHeight;
  if (!silent && !S.chatOpen && !msg.sys && msg.pid !== S.me) { S.unread++; updateBadge(); }
}
function updateBadge() {
  for (const id of ['#chatBadge', '#lobbyBadge']) { const b = $(id); b.textContent = S.unread; b.classList.toggle('hidden', !S.unread); }
}
function openChat() { S.chatOpen = true; $('#chat').classList.add('open'); S.unread = 0; updateBadge(); }
function closeChat() { S.chatOpen = false; $('#chat').classList.remove('open'); }
$('#btnChat').onclick = $('#lobbyChat').onclick = () => { Sound.play('click'); S.chatOpen ? closeChat() : openChat(); };
$('#chatClose').onclick = () => closeChat();
$('#chatForm').onsubmit = e => {
  e.preventDefault();
  const v = $('#chatInput').value.trim();
  if (!v) return;
  send({ t: 'chat', text: v });
  $('#chatInput').value = '';
};
for (const em of EMOTES) {
  const mk = () => { const b = document.createElement('button'); b.type = 'button'; b.textContent = em; b.onclick = () => { Sound.init(); send({ t: 'emote', emoji: em }); }; return b; };
  $('#quickEmo').appendChild(mk());
  if (EMOTES.indexOf(em) < 8) $('#emoteBar').appendChild(mk());
}
for (const ph of PHRASES) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = ph;
  b.onclick = () => send({ t: 'chat', text: ph });
  $('#quickPhrases').appendChild(b);
}

// ============================================================ home screen
function saveProfile() { store('wp_profile', profile); if (S.ws && S.ws.readyState === 1) send({ t: 'profile', name: profile.name, avatar: profile.avatar }); }
$('#nameInput').value = profile.name;
$('#avatarBtn').textContent = profile.avatar;
$('#nameInput').addEventListener('change', () => { profile.name = $('#nameInput').value.trim().slice(0, 16) || profile.name; $('#nameInput').value = profile.name; saveProfile(); });
$('#avatarBtn').onclick = () => { Sound.init(); Sound.play('pop'); $('#avatarGrid').classList.toggle('hidden'); };
for (const a of AVATARS) {
  const b = document.createElement('button');
  b.textContent = a;
  if (a === profile.avatar) b.classList.add('sel');
  b.onclick = () => {
    profile.avatar = a; $('#avatarBtn').textContent = a; Sound.play('pop');
    document.querySelectorAll('#avatarGrid button').forEach(x => x.classList.toggle('sel', x === b));
    $('#avatarGrid').classList.add('hidden'); saveProfile();
  };
  $('#avatarGrid').appendChild(b);
}
$('#playerCount').innerHTML = PLAYER_COUNTS.map(n => `<button data-n="${n}">${n}</button>`).join('');
document.querySelectorAll('#playerCount button').forEach(b => {
  b.classList.toggle('sel', Number(b.dataset.n) === profile.players);
  b.onclick = () => {
    Sound.init(); Sound.play('click');
    profile.players = Number(b.dataset.n); store('wp_profile', profile);
    document.querySelectorAll('#playerCount button').forEach(x => x.classList.toggle('sel', x === b));
  };
});
const ready = () => { Sound.init(); Sound.play('click'); profile.name = $('#nameInput').value.trim().slice(0, 16) || profile.name; saveProfile(); };
$('#btnSolo').onclick = () => { ready(); send({ t: 'create', settings: { maxPlayers: profile.players, isPublic: false }, bots: profile.players - 1, autostart: true }); };
$('#btnQuick').onclick = () => { ready(); send({ t: 'quick', maxPlayers: profile.players }); };
$('#btnCreate').onclick = () => { ready(); send({ t: 'create', settings: { maxPlayers: profile.players, isPublic: false } }); };
$('#btnJoin').onclick = () => {
  const code = $('#joinCode').value.trim().toUpperCase();
  if (code.length < 4) { toast('Type the room code first'); Sound.play('error'); return; }
  ready(); send({ t: 'join', code });
};
$('#joinCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnJoin').click(); });
$('#btnBrowse').onclick = () => { ready(); send({ t: 'list' }); };
$('#btnRules').onclick = () => { Sound.init(); Sound.play('click'); showRules(); };
$('#btnSettingsHome').onclick = $('#btnSettings').onclick = () => { Sound.init(); Sound.play('click'); showSettings(); };

// lobby buttons
$('#lobbyBack').onclick = () => { Sound.play('click'); send({ t: 'leave' }); };
$('#btnAddBot').onclick = () => { Sound.play('click'); send({ t: 'addBot' }); };
$('#btnStart').onclick = () => { Sound.init(); Sound.play('click'); send({ t: 'start' }); };
$('#btnCopy').onclick = () => {
  const url = location.origin + location.pathname + '?room=' + S.room.code;
  const done = () => { toast('🔗 Invite link copied! Send it to your friends'); Sound.play('pop'); };
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt('Copy this link:', url));
  else prompt('Copy this link:', url);
};

$('#lobbySettings').onclick = () => { Sound.init(); Sound.play('click'); showSettings(); };

// game top bar
function confirmLeave() {
  const humans = S.room ? S.room.members.filter(m => !m.isBot && m.id !== S.me).length : 0;
  const box = openModal(`<h2>Leave the party? 🥺</h2><p style="text-align:center">${humans ? 'A bot will take over your cards.' : 'This game will end.'}</p><div class="row" style="justify-content:center"><button class="btn red" id="cfLeave">🚪 Leave</button><button class="btn ghost" data-close>Stay</button></div>`, 'confirm');
  box.querySelector('#cfLeave').onclick = () => { closeModal(); send({ t: 'leave' }); };
}
$('#btnLeave').onclick = () => { Sound.play('click'); confirmLeave(); };
$('#btnEmote').onclick = () => { Sound.init(); Sound.play('pop'); $('#emoteBar').classList.toggle('open'); };
$('#emoteBar').addEventListener('click', e => { if (e.target.tagName === 'BUTTON') setTimeout(() => $('#emoteBar').classList.remove('open'), 250); });

function showReplaced() {
  const box = openModal('<h2>Playing in another tab 📑</h2><p style="text-align:center">This game was opened in another tab or window, so this one paused.</p><div class="row" style="justify-content:center"><button class="btn green" id="useHere">▶ Play here instead</button></div>', 'replaced', false);
  box.querySelector('#useHere').onclick = () => { S.replaced = false; closeModal(); connect(); };
}
$('#btnScores').onclick = () => { Sound.play('click'); showScores(); };
$('#btnSort').onclick = () => { prefs.sort = !prefs.sort; store('wp_prefs', prefs); Sound.play('shuffle'); toast(prefs.sort ? 'Hand auto-sorted 🔀' : 'Sorting off'); if (S.game) renderHand(S.game); };
$('#btnMusic').onclick = () => { Sound.init(); Sound.setMusic(!Sound.prefs.musicOn); syncSoundButtons(); };
$('#btnSfx').onclick = () => { Sound.init(); Sound.setSfx(!Sound.prefs.sfxOn); syncSoundButtons(); Sound.play('click'); };
syncSoundButtons();

// browsers need a user gesture before audio can start
document.addEventListener('pointerdown', () => Sound.init(), { once: true });

// invite link ?room=CODE
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) {
  S.pendingJoin = urlRoom.toUpperCase();
  $('#joinCode').value = S.pendingJoin;
  history.replaceState(null, '', location.pathname);
}

showScreen('home');
connect();
