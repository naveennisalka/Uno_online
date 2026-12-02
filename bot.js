'use strict';
// Bot brains for Wild Party. Also used to suggest a move to human players (hint system)
// and to auto-play for players who are away.
const { COLORS } = require('./game');

const BOT_NAMES = [
  'Captain Shuffle', 'Sir Skips-a-Lot', 'Wild Wanda', 'Draw-Four Dave', 'Reverse Rita',
  'Lady Luck', 'Professor Plus-Two', 'Grandma Gamble', 'Cardi Bean', 'Mr. Wiggles',
  'Sneaky Pete', 'Duchess Discard', 'Turbo Turtle', 'Noodle Ninja',
];
const BOT_AVATARS = ['🤖', '👾', '🐙', '🦖', '🐸', '🦉', '🐷', '🦄', '🐔', '🐳', '🐹', '🦝', '🐢', '🦜'];

const LINES = {
  hit: ['Noooo! 😭', 'Why me?!', 'I will remember this...', 'Ouch! My hand is getting heavy', 'Rude! 😤', 'That was personal!'],
  skip: ['Wait, I was about to play!', 'Skipped again?!', 'Hey! 😠'],
  attack: ['Hehe 😈', 'Take that!', 'Nothing personal 😇', 'Muahahaha!', 'Sorry not sorry'],
  uno: ['One card left! 😎', 'UNO!! 🎉', 'Getting close...'],
  win: ['GG! 🏆', 'Too easy 😎', 'I am the card master!', 'Victory dance time 💃'],
  lose: ['GG well played 👏', 'Next time...', 'I let you win 😅'],
  caught: ['Oops 🙈', 'Darn it, forgot again!', 'Noooo I was gonna say it!'],
};
const pick = a => (a.length ? a[Math.floor(Math.random() * a.length)] : undefined);

function bestColor(hand, excludeId) {
  const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
  const pts = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const c of hand) {
    if (c.id === excludeId || c.color === 'wild') continue;
    counts[c.color]++;
    pts[c.color] += c.value.length > 1 ? 20 : Number(c.value);
  }
  let best = null, bestScore = -1;
  for (const col of COLORS) {
    const s = counts[col] * 100 + pts[col];
    if (s > bestScore) { best = col; bestScore = s; }
  }
  return bestScore <= 0 ? pick(COLORS) : best;
}

/** returns an action object for seat i */
function decide(game, i, level = 'normal') {
  const me = game.seats[i];
  const hand = me.hand;
  if (game.phase === 'firstColor') return { type: 'color', color: bestColor(hand) };

  if (game.phase === 'wild4Decision') {
    const stack = hand.find(c => c.value === 'wild4');
    if (stack && game.settings.stacking) return { type: 'play', cardId: stack.id, color: bestColor(hand, stack.id) };
    const chance = { easy: 0.1, normal: 0.22, hard: 0.35 }[level] || 0.2;
    return Math.random() < chance ? { type: 'challenge' } : { type: 'accept' };
  }

  if (game.drawnCardId !== null) {
    const c = hand.find(x => x.id === game.drawnCardId);
    if (c && game.isPlayable(c, i) && (level !== 'easy' || Math.random() < 0.8)) {
      return { type: 'play', cardId: c.id, color: c.color === 'wild' ? bestColor(hand, c.id) : undefined, target: swapTarget(game, i) };
    }
    return { type: 'pass' };
  }

  const playable = hand.filter(c => game.isPlayable(c, i));
  if (!playable.length) return { type: 'draw' };

  let choice;
  if (level === 'easy') {
    choice = pick(playable);
  } else {
    const nextSeat = game.seats[game.next(i)];
    const danger = nextSeat.hand.length <= 2;
    const colorCount = {};
    for (const c of hand) colorCount[c.color] = (colorCount[c.color] || 0) + 1;
    const nonWild = playable.filter(c => c.color !== 'wild');
    let best = -Infinity;
    for (const c of playable) {
      let s = 0;
      const isAction = ['skip', 'reverse', 'draw2'].includes(c.value);
      if (c.color === 'wild') {
        s = c.value === 'wild4' ? -30 : -18;
        if (danger) s += 70;
        if (!nonWild.length) s += 40;
        if (hand.length <= 2) s += 30;
      } else {
        s = 10 + (isAction ? 4 : Number(c.value)) + (colorCount[c.color] || 0) * 4;
        if (isAction) s += danger ? 45 : (level === 'hard' ? -3 : 3);
        // hard bots like switching to their strongest color
        if (level === 'hard' && c.color !== game.currentColor && colorCount[c.color] > (colorCount[game.currentColor] || 0)) s += 8;
      }
      if (game.settings.sevenO && c.value === '7') {
        const fewest = Math.min(...game.seats.filter((_, k) => k !== i).map(x => x.hand.length));
        s += fewest < hand.length - 1 ? 25 : -25;
      }
      s += Math.random() * (level === 'hard' ? 2 : 6);
      if (s > best) { best = s; choice = c; }
    }
  }
  return {
    type: 'play', cardId: choice.id,
    color: choice.color === 'wild' ? bestColor(hand, choice.id) : undefined,
    target: swapTarget(game, i),
  };
}

function swapTarget(game, i) {
  if (!game.settings.sevenO) return undefined;
  let best = null;
  game.seats.forEach((s, k) => {
    if (k === i) return;
    if (!best || s.hand.length < best.hand.length) best = s;
  });
  return best && best.id;
}

/** best card for a human: returns a card id or null */
function suggest(game, i) {
  if (game.current !== i) return null;
  if (game.phase === 'wild4Decision' && !game.settings.stacking) return null;
  const a = decide(game, i, 'hard');
  return a.type === 'play' ? a.cardId : null;
}

module.exports = { decide, suggest, bestColor, BOT_NAMES, BOT_AVATARS, LINES, pick };
