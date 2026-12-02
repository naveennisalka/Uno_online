'use strict';
// ============================================================
//  Wild Party — rules engine (authoritative, runs on the server)
//  Implements the official shedding-card rules plus optional
//  house rules: stacking, 7-0 swap, jump-in, draw-to-match.
// ============================================================

const COLORS = ['red', 'yellow', 'green', 'blue'];

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;
const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, k) => k + MIN_PLAYERS);
// one 108-card deck for up to 6 players, two shuffled together for 7-10 so nobody runs dry
const decksFor = n => (n >= 7 ? 2 : 1);

function buildDeck(copies = 1) {
  const d = [];
  let id = 0; // ids stay unique across copies
  for (let k = 0; k < copies; k++) {
    for (const color of COLORS) {
      d.push({ id: id++, color, value: '0' });
      for (let n = 1; n <= 9; n++) {
        d.push({ id: id++, color, value: String(n) });
        d.push({ id: id++, color, value: String(n) });
      }
      for (const v of ['skip', 'reverse', 'draw2']) {
        d.push({ id: id++, color, value: v });
        d.push({ id: id++, color, value: v });
      }
    }
    for (let i = 0; i < 4; i++) {
      d.push({ id: id++, color: 'wild', value: 'wild' });
      d.push({ id: id++, color: 'wild', value: 'wild4' });
    }
  }
  return shuffle(d); // 108 cards per copy
}

function cardPoints(c) {
  if (c.value === 'wild' || c.value === 'wild4') return 50;
  if (c.value === 'skip' || c.value === 'reverse' || c.value === 'draw2') return 20;
  return Number(c.value);
}

const DEFAULT_SETTINGS = {
  maxPlayers: 4,
  stacking: false,      // stack +2 on +2 / +4 on +2 / +4 on +4
  sevenO: false,        // 7 = swap hands, 0 = rotate hands
  jumpIn: false,        // play an identical card out of turn
  drawToMatch: false,   // keep drawing until you can play
  scoreTarget: 500,     // 0 = single round
  turnTime: 30,         // seconds, 0 = no timer
  botLevel: 'normal',   // easy | normal | hard
  isPublic: true,
};

function sanitizeSettings(s, prev = DEFAULT_SETTINGS) {
  const o = { ...prev };
  if (!s || typeof s !== 'object') return o;
  if (PLAYER_COUNTS.includes(Number(s.maxPlayers))) o.maxPlayers = Number(s.maxPlayers);
  for (const k of ['stacking', 'sevenO', 'jumpIn', 'drawToMatch', 'isPublic']) if (k in s) o[k] = !!s[k];
  if ([0, 100, 200, 300, 500].includes(Number(s.scoreTarget))) o.scoreTarget = Number(s.scoreTarget);
  if ([0, 15, 20, 30, 45, 60].includes(Number(s.turnTime))) o.turnTime = Number(s.turnTime);
  if (['easy', 'normal', 'hard'].includes(s.botLevel)) o.botLevel = s.botLevel;
  return o;
}

class GameError extends Error {}

class Game {
  /** seats: array of member objects ({id,name,...}); hands & scores are stored on them */
  constructor(seats, settings) {
    this.seats = seats;
    this.settings = settings;
    this.round = 0;
    this.dealer = Math.floor(Math.random() * seats.length) - 1;
    this.events = [];
    this.turnKey = 0;
    for (const s of seats) { s.score = 0; s.hand = []; s.unoCalled = false; }
  }

  get n() { return this.seats.length; }
  get top() { return this.discard[this.discard.length - 1]; }
  ev(e) { this.events.push(e); }
  idx(pid) { return this.seats.findIndex(s => s.id === pid); }
  next(i, steps = 1) { return (((i + this.direction * steps) % this.n) + this.n) % this.n; }

  // ---------------------------------------------------------- round setup
  startRound() {
    this.round++;
    this.deck = buildDeck(decksFor(this.n));
    this.discard = [];
    this.direction = 1;
    this.pendingDraw = 0;
    this.pendingType = null;
    this.phase = 'playing';
    this.drawnCardId = null;
    this.unoVulnerable = null;
    this.wild4Info = null;
    this.roundResult = null;
    this.lastAction = null;
    for (const s of this.seats) { s.hand = []; s.unoCalled = false; }
    this.dealer = (this.dealer + 1 + this.n) % this.n;

    for (let k = 0; k < 7; k++) {
      for (let j = 1; j <= this.n; j++) {
        const s = this.seats[(this.dealer + j) % this.n];
        s.hand.push(this.deck.pop());
      }
    }
    this.ev({ k: 'deal', dealer: this.seats[this.dealer].id, order: this.dealOrder() });

    // flip first card — a Wild Draw 4 goes back into the deck
    let top = this.deck.pop();
    while (top.value === 'wild4') {
      this.deck.unshift(top);
      shuffle(this.deck);
      top = this.deck.pop();
    }
    this.discard.push(top);
    this.currentColor = top.color === 'wild' ? null : top.color;
    this.current = (this.dealer + 1) % this.n;
    this.ev({ k: 'flip', card: top });

    switch (top.value) {
      case 'skip':
        this.ev({ k: 'skip', pid: this.seats[this.current].id });
        this.current = this.next(this.current);
        break;
      case 'reverse':
        if (this.n === 2) {
          this.ev({ k: 'skip', pid: this.seats[this.current].id });
          this.current = this.next(this.current);
        } else {
          this.direction = -1;
          this.current = this.dealer; // dealer starts, play goes the other way
          this.ev({ k: 'reverse', dir: this.direction });
        }
        break;
      case 'draw2': {
        const v = this.current;
        this.drawCards(v, 2, 'penalty');
        this.ev({ k: 'skip', pid: this.seats[v].id });
        this.current = this.next(v);
        break;
      }
      case 'wild':
        this.phase = 'firstColor'; // first player chooses the color
        break;
    }
    this.startTurn();
    this.roundTurnKey = this.turnKey;
  }

  dealOrder() {
    const o = [];
    for (let j = 1; j <= this.n; j++) o.push(this.seats[(this.dealer + j) % this.n].id);
    return o;
  }

  startTurn() {
    this.turnKey++;
    this.turnStartedAt = Date.now();
  }

  // ---------------------------------------------------------- helpers
  refillDeck() {
    if (this.deck.length > 0) return;
    if (this.discard.length <= 1) return;
    const top = this.discard.pop();
    this.deck = shuffle(this.discard);
    this.discard = [top];
    this.ev({ k: 'reshuffle' });
  }

  drawCards(i, count, reason = 'draw') {
    const s = this.seats[i];
    const got = [];
    for (let k = 0; k < count; k++) {
      this.refillDeck();
      if (!this.deck.length) break;
      got.push(this.deck.pop());
    }
    s.hand.push(...got);
    if (s.hand.length > 1) s.unoCalled = false;
    if (this.unoVulnerable === s.id && s.hand.length !== 1) this.unoVulnerable = null;
    if (got.length) this.ev({ k: 'draw', pid: s.id, count: got.length, cards: got, reason, private: s.id });
    return got;
  }

  isPlayable(card, i = this.current) {
    if (!card) return false;
    if (this.phase === 'wild4Decision') return i === this.current && this.settings.stacking && card.value === 'wild4';
    if (this.phase !== 'playing') return false;
    if (i !== this.current) {
      // jump-in: identical card, out of turn
      const t = this.top;
      return this.settings.jumpIn && this.pendingDraw === 0 && !this.drawnCardId &&
        card.color !== 'wild' && card.color === t.color && card.value === t.value;
    }
    if (this.drawnCardId !== null && card.id !== this.drawnCardId) return false;
    if (this.pendingDraw > 0) {
      if (this.pendingType === 'draw2') return card.value === 'draw2' || card.value === 'wild4';
      return card.value === 'wild4';
    }
    if (card.color === 'wild') return true;
    return card.color === this.currentColor || card.value === this.top.value;
  }

  playableIds(i) {
    const s = this.seats[i];
    return s.hand.filter(c => this.isPlayable(c, i)).map(c => c.id);
  }

  closeUnoWindow(byPid) {
    if (this.unoVulnerable && this.unoVulnerable !== byPid) this.unoVulnerable = null;
  }

  // ---------------------------------------------------------- actions
  chooseFirstColor(i, color) {
    if (this.phase !== 'firstColor') throw new GameError('Not choosing a color now');
    if (i !== this.current) throw new GameError('Not your turn');
    if (!COLORS.includes(color)) throw new GameError('Pick a color');
    this.currentColor = color;
    this.phase = 'playing';
    this.ev({ k: 'color', pid: this.seats[i].id, color });
    this.startTurn();
  }

  play(i, cardId, chosenColor, swapTarget) {
    const p = this.seats[i];
    const card = p.hand.find(c => c.id === cardId);
    if (!card) throw new GameError("You don't have that card");
    let jumped = false;
    if (i !== this.current) {
      if (!this.isPlayable(card, i)) throw new GameError("It's not your turn");
      jumped = true;
    } else if (!this.isPlayable(card, i)) {
      if (this.drawnCardId !== null) throw new GameError('You can only play the card you just drew');
      throw new GameError("That card doesn't match");
    }
    if (card.color === 'wild' && !COLORS.includes(chosenColor)) throw new GameError('Choose a color');

    let swapIdx = -1;
    if (this.settings.sevenO && card.value === '7' && p.hand.length > 1) {
      swapIdx = this.idx(swapTarget);
      if (swapIdx < 0 || swapIdx === i) {
        // pick the opponent with the fewest cards if none was given
        swapIdx = this.seats.map((s, k) => k).filter(k => k !== i)
          .sort((a, b) => this.seats[a].hand.length - this.seats[b].hand.length)[0];
      }
    }

    if (jumped) {
      this.closeUnoWindow(p.id);
      this.current = i;
      this.ev({ k: 'jumpin', pid: p.id });
    }

    const illegal4 = card.value === 'wild4' &&
      p.hand.some(c => c.id !== card.id && c.color === this.currentColor);

    // move the card
    p.hand.splice(p.hand.indexOf(card), 1);
    this.discard.push(card);
    this.currentColor = card.color === 'wild' ? chosenColor : card.color;
    this.closeUnoWindow(p.id);
    this.drawnCardId = null;
    this.lastAction = { pid: p.id, card };
    this.ev({ k: 'play', pid: p.id, card, color: this.currentColor });

    // UNO bookkeeping
    if (p.hand.length === 1) {
      if (!p.unoCalled) this.unoVulnerable = p.id;
    } else if (p.hand.length > 1) p.unoCalled = false;

    // went out?
    if (p.hand.length === 0) {
      if (card.value === 'draw2' || card.value === 'wild4') {
        const v = this.next(i);
        const amt = this.pendingDraw + (card.value === 'draw2' ? 2 : 4);
        this.drawCards(v, amt, 'penalty');
      }
      this.pendingDraw = 0;
      this.endRound(i);
      return;
    }

    const prevPhase = this.phase;
    this.phase = 'playing';

    switch (card.value) {
      case 'skip': {
        const t = this.next(i);
        this.ev({ k: 'skip', pid: this.seats[t].id });
        this.current = this.next(i, 2);
        break;
      }
      case 'reverse':
        if (this.n === 2) {
          this.ev({ k: 'skip', pid: this.seats[this.next(i)].id });
          this.current = i;
        } else {
          this.direction *= -1;
          this.ev({ k: 'reverse', dir: this.direction });
          this.current = this.next(i);
        }
        break;
      case 'draw2': {
        const t = this.next(i);
        if (this.settings.stacking) {
          this.pendingDraw += 2;
          this.pendingType = 'draw2';
          this.ev({ k: 'stack', pid: this.seats[t].id, total: this.pendingDraw });
          this.current = t;
        } else {
          this.drawCards(t, 2, 'penalty');
          this.ev({ k: 'skip', pid: this.seats[t].id, silent: true });
          this.current = this.next(i, 2);
        }
        break;
      }
      case 'wild4': {
        const t = this.next(i);
        this.pendingDraw += 4;
        this.pendingType = 'wild4';
        this.wild4Info = { pid: p.id, illegal: illegal4, prevStack: prevPhase === 'wild4Decision' };
        this.phase = 'wild4Decision';
        this.ev({ k: 'stack', pid: this.seats[t].id, total: this.pendingDraw });
        this.current = t;
        break;
      }
      case '7':
        if (swapIdx >= 0) {
          const other = this.seats[swapIdx];
          [p.hand, other.hand] = [other.hand, p.hand];
          for (const s of [p, other]) s.unoCalled = s.hand.length === 1;
          if (this.unoVulnerable === p.id) this.unoVulnerable = null;
          this.ev({ k: 'swap', a: p.id, b: other.id });
        }
        this.current = this.next(i);
        break;
      case '0':
        if (this.settings.sevenO) {
          const hands = this.seats.map(s => s.hand);
          this.seats.forEach((s, k) => { s.hand = hands[this.next(k, -1)]; s.unoCalled = s.hand.length === 1; });
          this.unoVulnerable = null;
          this.ev({ k: 'rotate', dir: this.direction });
        }
        this.current = this.next(i);
        break;
      default:
        this.current = this.next(i);
    }
    this.startTurn();
  }

  draw(i) {
    if (i !== this.current) throw new GameError("It's not your turn");
    if (this.phase === 'wild4Decision') return this.accept(i);
    if (this.phase !== 'playing') throw new GameError("You can't draw now");
    if (this.drawnCardId !== null) throw new GameError('Play the drawn card or pass');
    const p = this.seats[i];
    this.closeUnoWindow(p.id);

    if (this.pendingDraw > 0) {
      const amt = this.pendingDraw;
      this.pendingDraw = 0; this.pendingType = null;
      this.drawCards(i, amt, 'penalty');
      this.ev({ k: 'skip', pid: p.id, silent: true });
      this.current = this.next(i);
      this.startTurn();
      return;
    }

    let last = null;
    if (this.settings.drawToMatch) {
      let guard = 0;
      do {
        const got = this.drawCards(i, 1);
        last = got[0];
        guard++;
      } while (last && !this.isPlayable(last, i) && guard < 60);
    } else {
      last = this.drawCards(i, 1)[0];
    }
    if (last && this.isPlayable(last, i)) {
      this.drawnCardId = last.id;
      this.startTurn();
    } else {
      this.current = this.next(i);
      this.startTurn();
    }
  }

  pass(i) {
    if (i !== this.current) throw new GameError("It's not your turn");
    if (this.drawnCardId === null) throw new GameError('Draw a card first');
    this.drawnCardId = null;
    this.ev({ k: 'pass', pid: this.seats[i].id });
    this.current = this.next(i);
    this.startTurn();
  }

  accept(i) {
    if (this.phase !== 'wild4Decision' || i !== this.current) throw new GameError('Nothing to accept');
    const amt = this.pendingDraw;
    this.pendingDraw = 0; this.pendingType = null; this.wild4Info = null;
    this.phase = 'playing';
    this.drawCards(i, amt, 'penalty');
    this.ev({ k: 'skip', pid: this.seats[i].id, silent: true });
    this.current = this.next(i);
    this.startTurn();
  }

  challenge(i) {
    if (this.phase !== 'wild4Decision' || i !== this.current) throw new GameError('Nothing to challenge');
    const info = this.wild4Info;
    const oi = this.idx(info.pid);
    const offender = this.seats[oi];
    const victim = this.seats[i];
    this.phase = 'playing';
    this.wild4Info = null;
    // let the challenger see the accused hand
    this.ev({ k: 'reveal', pid: offender.id, cards: offender.hand.slice(), private: victim.id });
    if (info.illegal) {
      const rest = this.pendingDraw - 4;
      this.pendingDraw = 0; this.pendingType = null;
      this.ev({ k: 'challenge', by: victim.id, target: offender.id, success: true });
      if (oi >= 0) this.drawCards(oi, 4, 'penalty');
      if (rest > 0) {
        this.drawCards(i, rest, 'penalty');
        this.current = this.next(i);
      }
      // otherwise the challenger takes a normal turn
    } else {
      const amt = this.pendingDraw + 2;
      this.pendingDraw = 0; this.pendingType = null;
      this.ev({ k: 'challenge', by: victim.id, target: offender.id, success: false });
      this.drawCards(i, amt, 'penalty');
      this.current = this.next(i);
    }
    this.startTurn();
  }

  callUno(i) {
    const p = this.seats[i];
    if (p.hand.length === 1 && this.unoVulnerable === p.id) {
      this.unoVulnerable = null;
      p.unoCalled = true;
      this.ev({ k: 'uno', pid: p.id });
      return;
    }
    if (p.hand.length === 2 && !p.unoCalled && (i === this.current || this.settings.jumpIn)) {
      p.unoCalled = true;
      this.ev({ k: 'uno', pid: p.id });
      return;
    }
    if (p.hand.length === 1 && p.unoCalled) throw new GameError('You already called UNO!');
    throw new GameError('You can only call UNO with 2 cards on your turn');
  }

  catchUno(i, targetId) {
    const ti = this.idx(targetId);
    if (ti < 0 || ti === i) throw new GameError('Nobody to catch');
    if (this.unoVulnerable !== targetId) throw new GameError('Too late!');
    this.unoVulnerable = null;
    this.ev({ k: 'caught', by: this.seats[i].id, target: targetId });
    this.drawCards(ti, 2, 'penalty');
  }

  timeout() {
    const i = this.current;
    const pid = this.seats[i].id;
    this.ev({ k: 'timeout', pid });
    if (this.phase === 'firstColor') return this.chooseFirstColor(i, COLORS[Math.floor(Math.random() * 4)]);
    if (this.phase === 'wild4Decision') return this.accept(i);
    if (this.phase !== 'playing') return;
    if (this.drawnCardId !== null) return this.pass(i);
    this.draw(i);
    if (this.drawnCardId !== null && this.current === i) this.pass(i);
  }

  endRound(wi) {
    const w = this.seats[wi];
    let points = 0;
    const hands = this.seats.map(s => {
      const pts = s.hand.reduce((a, c) => a + cardPoints(c), 0);
      if (s !== w) points += pts;
      return { id: s.id, cards: s.hand.slice(), pts };
    });
    w.score += points;
    this.unoVulnerable = null;
    this.drawnCardId = null;
    const target = this.settings.scoreTarget;
    const over = target === 0 || w.score >= target;
    this.phase = over ? 'gameOver' : 'roundOver';
    this.roundResult = {
      winnerId: w.id, points, hands,
      champion: over ? [...this.seats].sort((a, b) => b.score - a.score)[0].id : null,
    };
    this.ev({ k: 'win', pid: w.id, points, over });
    this.turnKey++;
  }
}

module.exports = { Game, GameError, COLORS, buildDeck, decksFor, cardPoints, DEFAULT_SETTINGS, sanitizeSettings, shuffle, MIN_PLAYERS, MAX_PLAYERS, PLAYER_COUNTS };
