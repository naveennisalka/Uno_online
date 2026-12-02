'use strict';
// ============================================================
//  Wild Party — multiplayer card game server
//  Zero dependencies: plain Node.js (v16+). Run:  node server.js
// ============================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { Game, GameError, DEFAULT_SETTINGS, sanitizeSettings, PLAYER_COUNTS } = require('./game');
const Bot = require('./bot');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');

// ------------------------------------------------------------ static files
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2',
};
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ------------------------------------------------------------ minimal WebSocket (RFC 6455)
class WS extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket; this.buf = Buffer.alloc(0); this.frags = []; this.open = true; this.alive = true;
    socket.setNoDelay(true);
    socket.on('data', d => this.onData(d));
    socket.on('close', () => this.onClose());
    socket.on('error', () => this.onClose());
  }
  onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = b0 & 0x80, op = b0 & 0x0f, masked = b1 & 0x80;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (len > 256 * 1024) return this.destroy();
      const maskOff = off;
      if (masked) off += 4;
      if (this.buf.length < off + len) return;
      let payload = Buffer.from(this.buf.subarray(off, off + len));
      if (masked) { const m = this.buf.subarray(maskOff, maskOff + 4); for (let k = 0; k < payload.length; k++) payload[k] ^= m[k & 3]; }
      this.buf = this.buf.subarray(off + len);
      this.alive = true;
      if (op === 0x8) return this.close();
      if (op === 0x9) { this.frame(0xA, payload); continue; }
      if (op === 0xA) continue;
      if (op === 0x1 || op === 0x2) { this.frags = [payload]; this.fragOp = op; }
      else if (op === 0x0) this.frags.push(payload);
      else continue;
      if (fin) {
        const msg = Buffer.concat(this.frags); this.frags = [];
        if (this.fragOp === 0x1) this.emit('message', msg.toString('utf8'));
      }
    }
  }
  frame(op, data) {
    if (!this.open) return;
    const len = data.length; let h;
    if (len < 126) { h = Buffer.alloc(2); h[1] = len; }
    else if (len < 65536) { h = Buffer.alloc(4); h[1] = 126; h.writeUInt16BE(len, 2); }
    else { h = Buffer.alloc(10); h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2); }
    h[0] = 0x80 | op;
    try { this.socket.write(Buffer.concat([h, data])); } catch { /* ignore */ }
  }
  send(obj) { this.frame(0x1, Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj))); }
  ping() { this.frame(0x9, Buffer.alloc(0)); }
  close() { if (!this.open) return; this.frame(0x8, Buffer.alloc(0)); this.open = false; try { this.socket.end(); } catch {} this.onClose(); }
  destroy() { this.open = false; try { this.socket.destroy(); } catch {} this.onClose(); }
  onClose() { if (this.closed) return; this.closed = true; this.open = false; this.emit('close'); }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return socket.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  onConnection(new WS(socket));
});

const sockets = new Set();
setInterval(() => {
  for (const ws of sockets) {
    if (!ws.alive) { ws.destroy(); continue; }
    ws.alive = false; ws.ping();
  }
}, 25000);

// ------------------------------------------------------------ state
const sessions = new Map(); // token -> session (a human player)
const rooms = new Map();    // code -> room
const rid = (n = 8) => crypto.randomBytes(n).toString('base64url').slice(0, n);
const AVATARS_OK = s => typeof s === 'string' && s.length > 0 && s.length <= 12;
const cleanText = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

function onConnection(ws) {
  sockets.add(ws);
  let sess = null;
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    if (msg.t === 'hello') {
      sess = hello(ws, msg);
      return;
    }
    if (!sess) return;
    try { handle(sess, msg); }
    catch (e) {
      if (e instanceof GameError) ws.send({ t: 'error', msg: e.message });
      else { console.error(e); ws.send({ t: 'error', msg: 'Something went wrong' }); }
    }
  });
  ws.on('close', () => {
    sockets.delete(ws);
    if (sess && sess.ws === ws) {
      sess.ws = null; sess.connected = false; sess.awaySince = Date.now();
      const room = rooms.get(sess.roomCode);
      if (room) { broadcast(room, []); schedule(room); }
    }
  });
}

function hello(ws, msg) {
  let token = typeof msg.token === 'string' && msg.token.length >= 16 && msg.token.length <= 64 ? msg.token : null;
  let sess = token && sessions.get(token);
  if (!sess) {
    token = token || rid(24);
    sess = { token, id: 'p' + rid(8), name: 'Player', avatar: '🦊', isBot: false, connected: false, score: 0, hand: [] };
    sessions.set(token, sess);
  }
  const old = sess.ws;
  sess.ws = ws; sess.connected = true; sess.awaySince = null; sess.lastSeen = Date.now();
  if (old && old !== ws) { old.send({ t: 'replaced' }); old.close(); }
  const nm = cleanText(msg.name, 16); if (nm) sess.name = nm;
  if (AVATARS_OK(msg.avatar)) sess.avatar = msg.avatar;
  ws.send({ t: 'welcome', id: sess.id, token: sess.token });
  const room = rooms.get(sess.roomCode);
  if (room && room.members.includes(sess)) {
    ws.send({ t: 'chatHistory', list: room.chat });
    broadcast(room, []);
    schedule(room);
  } else sess.roomCode = null;
  return sess;
}

// ------------------------------------------------------------ rooms
function createRoom(host, settings) {
  const room = {
    code: newCode(), hostId: host.id, members: [], chat: [],
    settings: sanitizeSettings(settings, DEFAULT_SETTINGS), game: null,
    timers: {}, lastKey: -1, lastBotChat: 0, created: Date.now(),
  };
  rooms.set(room.code, room);
  return room;
}

function joinRoom(sess, room) {
  if (sess.roomCode === room.code && room.members.includes(sess)) return;
  if (room.game) throw new GameError('That game already started');
  if (room.members.length >= room.settings.maxPlayers) throw new GameError('Room is full');
  leaveRoom(sess, true);
  room.members.push(sess);
  sess.roomCode = room.code; sess.score = 0; sess.hand = [];
  sess.ws && sess.ws.send({ t: 'chatHistory', list: room.chat });
  systemChat(room, `${sess.avatar} ${sess.name} joined the party!`);
  broadcast(room, []);
}

function makeBot(room) {
  const used = new Set(room.members.map(m => m.name));
  const name = Bot.pick(Bot.BOT_NAMES.filter(n => !used.has(n))) || 'Bot ' + rid(3);
  const usedAv = new Set(room.members.map(m => m.avatar));
  const avatar = Bot.pick(Bot.BOT_AVATARS.filter(a => !usedAv.has(a))) || Bot.pick(Bot.BOT_AVATARS);
  return { id: 'b' + rid(8), name, avatar, isBot: true, connected: true, score: 0, hand: [] };
}

function replaceWithBot(room, sess) {
  const bot = makeBot(room);
  bot.name = sess.name + ' (bot)'; bot.avatar = '🤖';
  bot.hand = sess.hand; bot.score = sess.score; bot.unoCalled = sess.unoCalled;
  const g = room.game;
  room.members[room.members.indexOf(sess)] = bot;
  if (g) {
    const si = g.seats.indexOf(sess);
    if (si >= 0) g.seats[si] = bot;
    if (g.unoVulnerable === sess.id) g.unoVulnerable = null;
    if (g.wild4Info && g.wild4Info.pid === sess.id) g.wild4Info.pid = bot.id;
    if (g.roundResult) {
      if (g.roundResult.winnerId === sess.id) g.roundResult.winnerId = bot.id;
      for (const h of g.roundResult.hands) if (h.id === sess.id) h.id = bot.id;
    }
  }
  return bot;
}

function leaveRoom(sess, silent) {
  const room = rooms.get(sess.roomCode);
  sess.roomCode = null;
  // tell the leaver first: the room may be destroyed below (last human out), and the back button
  // must work even if the room is already gone (server restart, timed out)
  if (!silent && sess.ws) sess.ws.send({ t: 'left' });
  if (!room) return;
  const i = room.members.indexOf(sess);
  if (i < 0) return;
  if (room.game) replaceWithBot(room, sess);
  else room.members.splice(i, 1);
  sess.hand = [];
  const humans = room.members.filter(m => !m.isBot);
  if (!humans.length) return destroyRoom(room);
  if (room.hostId === sess.id) room.hostId = humans[0].id;
  systemChat(room, `${sess.name} left the party 👋`);
  room.lastKey = -1;
  broadcast(room, []);
  schedule(room);
}

function destroyRoom(room) {
  for (const k in room.timers) clearTimeout(room.timers[k]);
  (room.catchTimers || []).forEach(clearTimeout);
  rooms.delete(room.code);
}

// clean up rooms of people who never came back
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const m of room.members.slice()) {
      if (m.isBot || m.connected) continue;
      const away = now - (m.awaySince || now);
      if (!room.game && away > 60000) { leaveRoom(m, true); }
      else if (room.game && away > 180000) { m.roomCode = null; replaceWithBot(room, m); systemChat(room, `🤖 A bot took over for ${m.name}`); broadcast(room, []); schedule(room); }
    }
    if (rooms.has(room.code) && !room.members.some(m => !m.isBot && m.connected) && now - Math.max(...room.members.map(m => m.awaySince || 0)) > 300000) destroyRoom(room);
  }
  for (const [token, s] of sessions) {
    if (!s.connected && !s.roomCode && now - (s.awaySince || now) > 3600000) sessions.delete(token);
  }
}, 10000);

// ------------------------------------------------------------ view / broadcast
function view(room, me) {
  const g = room.game;
  const base = {
    code: room.code, hostId: room.hostId, you: me.id, settings: room.settings,
    status: g ? 'game' : 'lobby',
    members: room.members.map(m => ({ id: m.id, name: m.name, avatar: m.avatar, isBot: m.isBot, connected: m.isBot || m.connected, score: m.score || 0 })),
  };
  if (!g) return base;
  const mi = g.seats.indexOf(me);
  const myTurn = mi === g.current;
  base.game = {
    round: g.round, phase: g.phase, direction: g.direction,
    current: g.seats[g.current].id, dealer: g.seats[g.dealer].id,
    currentColor: g.currentColor, top: g.top, pile: g.discard.slice(-6),
    pendingDraw: g.pendingDraw, pendingType: g.pendingType, deckCount: g.deck.length,
    players: g.seats.map(s => ({ id: s.id, count: s.hand.length, unoCalled: !!s.unoCalled, score: s.score })),
    hand: mi >= 0 ? me.hand : [],
    playable: mi >= 0 ? g.playableIds(mi) : [],
    suggest: mi >= 0 && myTurn ? suggestion(g, mi) : null,
    drawnCardId: myTurn ? g.drawnCardId : null,
    unoVulnerable: g.unoVulnerable,
    canCallUno: mi >= 0 && me.hand.length === 2 && !me.unoCalled && (myTurn || room.settings.jumpIn) && g.phase === 'playing',
    wild4From: g.wild4Info ? g.wild4Info.pid : null,
    deadline: g.deadline || null, now: Date.now(),
    roundResult: g.roundResult,
  };
  return base;
}

function suggestion(g, mi) {
  const key = g.turnKey + ':' + mi;
  if (!g.suggested || g.suggested.key !== key) g.suggested = { key, id: Bot.suggest(g, mi) };
  return g.suggested.id;
}

function broadcast(room, events) {
  for (const m of room.members) {
    if (m.isBot || !m.ws) continue;
    const evs = events.map(e => (e.private && e.private !== m.id && e.cards) ? { ...e, cards: undefined } : e);
    m.ws.send({ t: 'room', room: view(room, m), events: evs });
  }
}

function systemChat(room, text) { pushChat(room, { sys: true, text }); }
function pushChat(room, msg) {
  msg.id = rid(6); msg.ts = Date.now();
  room.chat.push(msg);
  if (room.chat.length > 60) room.chat.shift();
  for (const m of room.members) if (!m.isBot && m.ws) m.ws.send({ t: 'chat', msg });
}
function botSay(room, bot, lines, delay = 900) {
  if (!bot || !bot.isBot || Date.now() - room.lastBotChat < 2500) return;
  room.lastBotChat = Date.now();
  setTimeout(() => {
    if (rooms.get(room.code) !== room || !room.members.includes(bot)) return;
    pushChat(room, { pid: bot.id, name: bot.name, avatar: bot.avatar, text: Bot.pick(lines) });
  }, delay);
}

// ------------------------------------------------------------ game flow
function afterAction(room) {
  const g = room.game;
  if (!g) return;
  const events = g.events.splice(0);
  schedule(room);
  broadcast(room, events);
  botChatter(room, events);
}

function botChatter(room, events) {
  const byId = id => room.members.find(m => m.id === id);
  for (const e of events) {
    if (Math.random() > 0.4) continue;
    if (e.k === 'draw' && e.reason === 'penalty' && e.count >= 2) botSay(room, byId(e.pid), Bot.LINES.hit);
    else if (e.k === 'play' && (e.card.value === 'wild4' || e.card.value === 'draw2')) botSay(room, byId(e.pid), Bot.LINES.attack, 600);
    else if (e.k === 'skip' && !e.silent) botSay(room, byId(e.pid), Bot.LINES.skip);
    else if (e.k === 'caught') botSay(room, byId(e.target), Bot.LINES.caught);
    else if (e.k === 'uno') botSay(room, byId(e.pid), Bot.LINES.uno, 500);
  }
  const win = events.find(e => e.k === 'win');
  if (win) {
    const w = byId(win.pid);
    if (w && w.isBot) { room.lastBotChat = 0; botSay(room, w, Bot.LINES.win, 1200); }
    else { const loser = room.members.find(m => m.isBot); room.lastBotChat = 0; botSay(room, loser, Bot.LINES.lose, 1800); }
  }
}

const ANIM_GRACE = 1800; // clients play animations before the turn starts
const BOT_SPEED = Number(process.env.BOT_SPEED) || 1; // >1 = faster bots (testing)
function schedule(room) {
  const g = room.game;
  if (!g) return;
  const T = room.timers;
  // bots try to catch a player who forgot to call UNO
  const vulnKey = g.unoVulnerable ? g.unoVulnerable + ':' + g.turnKey : null;
  if (vulnKey && room.vulnKey !== vulnKey) {
    room.vulnKey = vulnKey;
    const target = g.unoVulnerable;
    const chance = { easy: 0.25, normal: 0.5, hard: 0.8 }[room.settings.botLevel];
    let firstDelay = Infinity;
    for (const b of g.seats) {
      if (!b.isBot || b.id === target || Math.random() > chance) continue;
      firstDelay = Math.min(firstDelay, 1500 + Math.random() * 2500);
    }
    if (firstDelay < Infinity) {
      const catcher = g.seats.filter(b => b.isBot && b.id !== target);
      clearTimeout(T.catch);
      T.catch = setTimeout(() => {
        if (room.game !== g || g.unoVulnerable !== target) return;
        const b = catcher[Math.floor(Math.random() * catcher.length)];
        const bi = g.seats.indexOf(b);
        if (bi < 0) return;
        try { g.catchUno(bi, target); botSay(room, b, ['Caught you! 😏', 'You forgot something! 🤭', 'UNO police! 🚨']); } catch { return; }
        afterAction(room);
      }, firstDelay);
    }
  }

  // Re-plan when the turn changes OR when the player whose turn it is disconnects, comes back or is
  // replaced by a bot. (Keying on the turn alone froze the game forever when the timer was off.)
  const who = ['playing', 'firstColor', 'wild4Decision'].includes(g.phase) ? g.seats[g.current] : null;
  const planKey = g.turnKey + ':' + g.phase + ':' + (who ? who.id + (who.isBot ? 'b' : who.connected ? 'c' : 'd') : '');
  if (room.lastKey === planKey) return;
  room.lastKey = planKey;
  clearTimeout(T.turn); clearTimeout(T.bot); clearTimeout(T.round);
  g.deadline = null;

  if (g.phase === 'roundOver') {
    T.round = setTimeout(() => { if (room.game === g && g.phase === 'roundOver') { g.startRound(); afterAction(room); } }, 16000);
    return;
  }
  if (!['playing', 'firstColor', 'wild4Decision'].includes(g.phase)) return;
  const actor = g.seats[g.current];
  if (actor.isBot) {
    T.bot = setTimeout(() => autoAct(room, g.turnKey), (1100 + Math.random() * 900 + (g.turnKey === g.roundTurnKey ? 2600 : 0)) / BOT_SPEED);
  } else if (!actor.connected) {
    T.bot = setTimeout(() => autoAct(room, g.turnKey), 8000); // time to come back after a refresh
  } else if (room.settings.turnTime) {
    const ms = room.settings.turnTime * 1000;
    const extra = ANIM_GRACE + (g.turnKey === g.roundTurnKey ? 2600 : 0);
    g.deadline = Date.now() + ms + extra;
    const key = g.turnKey;
    T.turn = setTimeout(() => {
      if (room.game !== g || g.turnKey !== key) return;
      try { g.timeout(); } catch (e) { console.error(e); }
      afterAction(room);
    }, ms + extra + 300);
  }
}

function autoAct(room, key) {
  const g = room.game;
  if (!g || g.turnKey !== key) return;
  const i = g.current;
  const s = g.seats[i];
  if (!s.isBot && s.connected) return;
  const level = s.isBot ? room.settings.botLevel : 'normal';
  const a = Bot.decide(g, i, level);
  try {
    switch (a.type) {
      case 'play':
        if (s.hand.length === 2 && Math.random() < ({ easy: 0.6, normal: 0.85, hard: 0.97 }[level])) { try { g.callUno(i); } catch {} }
        g.play(i, a.cardId, a.color, a.target); break;
      case 'draw': g.draw(i); break;
      case 'pass': g.pass(i); break;
      case 'challenge': g.challenge(i); break;
      case 'accept': g.accept(i); break;
      case 'color': g.chooseFirstColor(i, a.color); break;
    }
  } catch (e) {
    console.error('bot error', e.message);
    try { g.timeout(); } catch {}
  }
  afterAction(room);
}

function startGame(room) {
  if (room.members.length < 2) throw new GameError('Need at least 2 players — add a bot!');
  room.game = new Game(room.members.slice(), room.settings);
  room.lastKey = -1;
  room.game.startRound();
  systemChat(room, '🎉 Game on! Good luck everyone!');
  afterAction(room);
}

// ------------------------------------------------------------ message handler
function handle(sess, msg) {
  const room = rooms.get(sess.roomCode);
  const isHost = room && room.hostId === sess.id;
  const g = room && room.game;
  const seat = g ? g.seats.indexOf(sess) : -1;
  const need = (cond, text) => { if (!cond) throw new GameError(text); };

  switch (msg.t) {
    case 'profile': {
      const nm = cleanText(msg.name, 16); if (nm) sess.name = nm;
      if (AVATARS_OK(msg.avatar)) sess.avatar = msg.avatar;
      if (room) broadcast(room, []);
      return;
    }
    case 'list': {
      const list = [...rooms.values()].filter(r => r.settings.isPublic && !r.game && r.members.length < r.settings.maxPlayers)
        .slice(0, 30).map(r => ({
          code: r.code, count: r.members.length, max: r.settings.maxPlayers,
          host: (r.members.find(m => m.id === r.hostId) || {}).name, settings: r.settings,
        }));
      sess.ws.send({ t: 'list', list });
      return;
    }
    case 'create': {
      leaveRoom(sess, true);
      const r = createRoom(sess, msg.settings);
      joinRoom(sess, r);
      if (msg.bots) {
        const n = Math.min(Number(msg.bots) || 0, r.settings.maxPlayers - 1);
        for (let k = 0; k < n; k++) r.members.push(makeBot(r));
        broadcast(r, []);
      }
      if (msg.autostart) startGame(r);
      return;
    }
    case 'join': {
      const code = String(msg.code || '').toUpperCase().trim();
      const r = rooms.get(code);
      need(r, 'Room not found — check the code');
      joinRoom(sess, r);
      return;
    }
    case 'quick': {
      const max = PLAYER_COUNTS.includes(Number(msg.maxPlayers)) ? Number(msg.maxPlayers) : null;
      let r = [...rooms.values()].find(x => x.settings.isPublic && !x.game && x.members.length < x.settings.maxPlayers &&
        (!max || x.settings.maxPlayers === max) && x.members.some(m => !m.isBot && m.connected));
      if (!r) r = createRoom(sess, { ...DEFAULT_SETTINGS, maxPlayers: max || 4, isPublic: true });
      joinRoom(sess, r);
      return;
    }
    case 'leave': leaveRoom(sess); return;
  }

  need(room, 'You are not in a room');

  switch (msg.t) {
    case 'chat': {
      const text = cleanText(msg.text, 200);
      if (!text) return;
      const now = Date.now();
      if (now - (sess.lastChat || 0) < 400) return;
      sess.lastChat = now;
      pushChat(room, { pid: sess.id, name: sess.name, avatar: sess.avatar, text });
      return;
    }
    case 'emote': {
      const e = cleanText(msg.emoji, 12);
      const now = Date.now();
      if (!e || now - (sess.lastEmote || 0) < 300) return;
      sess.lastEmote = now;
      for (const m of room.members) if (!m.isBot && m.ws) m.ws.send({ t: 'emote', pid: sess.id, emoji: e });
      return;
    }
    case 'settings':
      need(isHost, 'Only the host can change settings');
      need(!g, 'Game in progress');
      {
        const s = sanitizeSettings(msg.settings, room.settings);
        need(s.maxPlayers >= room.members.length, 'Remove players first');
        room.settings = s;
      }
      broadcast(room, []);
      return;
    case 'addBot':
      need(isHost, 'Only the host can add bots');
      need(!g, 'Game in progress');
      need(room.members.length < room.settings.maxPlayers, 'Room is full');
      room.members.push(makeBot(room));
      broadcast(room, []);
      return;
    case 'kick': {
      need(isHost, 'Only the host can do that');
      need(!g, 'Game in progress');
      const m = room.members.find(x => x.id === msg.id);
      need(m && m !== sess, 'Not found');
      if (m.isBot) room.members.splice(room.members.indexOf(m), 1);
      else { leaveRoom(m, true); m.ws && m.ws.send({ t: 'kicked' }); }
      broadcast(room, []);
      return;
    }
    case 'start':
      need(isHost, 'Only the host can start');
      need(!g || g.phase === 'gameOver', 'Already playing');
      startGame(room);
      return;
    case 'nextRound':
      need(isHost, 'Waiting for the host');
      need(g && g.phase === 'roundOver', 'Round not finished');
      g.startRound(); afterAction(room);
      return;
    case 'lobby':
      need(isHost, 'Only the host can do that');
      for (const k in room.timers) clearTimeout(room.timers[k]);
      room.game = null;
      room.members.forEach(m => { m.hand = []; m.score = 0; });
      broadcast(room, []);
      return;
  }

  need(g, 'No game running');
  need(seat >= 0, 'You are watching this game');
  switch (msg.t) {
    case 'play': g.play(seat, Number(msg.cardId), msg.color, msg.target); break;
    case 'draw': g.draw(seat); break;
    case 'pass': g.pass(seat); break;
    case 'uno': g.callUno(seat); break;
    case 'catch': g.catchUno(seat, msg.target); break;
    case 'challenge': g.challenge(seat); break;
    case 'accept': g.accept(seat); break;
    case 'color': g.chooseFirstColor(seat, msg.color); break;
    default: return;
  }
  afterAction(room);
}

server.listen(PORT, '0.0.0.0', () => {
  const nets = require('os').networkInterfaces();
  const lan = Object.entries(nets).flatMap(([name, addresses]) =>
    /^VMware Network Adapter VMnet/i.test(name) ? [] :
      (addresses || [])
        .filter(n => n && n.family === 'IPv4' && !n.internal)
        .map(n => ({ name, address: n.address }))
  );
  console.log('\n  🎉 Wild Party is running!\n');
  console.log(`  ➜ On this computer:   http://localhost:${PORT}`);
  for (const { name, address } of lan) console.log(`  ➜ On your network (${name}): http://${address}:${PORT}`);
  console.log('\n  Share the network link with friends on the same Wi-Fi, or deploy online (see README).\n');
});

module.exports = { server, rooms, sessions };
