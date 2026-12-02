# 🎉 Wild Party — online multiplayer card game

A web-based, real-time multiplayer color-matching card game (classic UNO-style rules) for **2 to 10 players**, with bots, in-game chat, emotes, themes, music, sound effects and animations. Works on desktop and on phones (upright or sideways).

**No dependencies.** It's plain Node.js, so there's no `npm install`.

## ▶ Run it

1. Install [Node.js](https://nodejs.org) 16 or newer.
2. In this folder run:

```bash
node server.js
```

3. Open **http://localhost:3000** in your browser.

The console also prints a **network link** (e.g. `http://192.168.1.20:3000`). Friends on the same Wi-Fi can open it to join you.
To use a different port: `PORT=8080 node server.js` (Windows PowerShell: `$env:PORT=8080; node server.js`).

On Windows, use the address labeled **Wi-Fi** or **Ethernet**; virtual adapter addresses (such as VMware VMnet) are not reachable by other devices on your Wi-Fi. If another device still cannot connect, allow Node.js through Windows Defender Firewall on **Private networks** and make sure both devices are on the same Wi-Fi (some guest networks block device-to-device connections).

## 🌍 Play online with friends anywhere

Pick one:

- **Quick tunnel (no account):** run the game, then in a second terminal
  `npx cloudflared tunnel --url http://localhost:3000` and share the `https://….trycloudflare.com` link.
- **Free hosting:** push this folder to GitHub and create a *Web Service* on [Render](https://render.com) or [Railway](https://railway.app).
  Build command: *(none)* · Start command: `node server.js`. WebSockets work out of the box.

## 🃏 Features

**Game modes**
- 🤖 Play vs Bots: instant game with 1–9 bots (Easy / Normal / Hard brains)
- 👥 Tables for 2 to 10 players. Seats arrange themselves around the table; with 7+ players two decks are shuffled together
- ⚡ Quick Match: auto-joins an open public room
- 🏠 Private rooms with a 5-letter code and a shareable invite link (`?room=CODE`)
- 🌍 Browse open public rooms
- Mix humans and bots in any room. If a player leaves, a bot takes over their hand. Refreshing the page reconnects you to your seat.
- The phone/browser back button works: lobby → home, in a game it asks before leaving, and it closes pop-ups first
- Opening the game in a second tab pauses the first one (with a "Play here instead" button) instead of the two fighting

**Official rules**
- 108-card deck, 7 cards each, dealer rotates every round
- Match by color, number or symbol · Skip · Reverse (acts as Skip with 2 players) · Draw Two · Wild · Wild Draw Four
- First-card rules (Skip/Reverse/+2/Wild flipped at the start; a +4 is reshuffled)
- Draw one card; if it's playable you may play it straight away or keep it
- **Wild +4 challenge:** if the player had a card of the current color they draw 4, otherwise the challenger draws 6
- **UNO call:** press UNO! (or `U`) when you get down to one card. Anyone can **catch** you for a +2 penalty before the next player acts
- Scoring: numbers = face value, action cards = 20, wilds = 50 · play to 100/200/300/**500** or a single round
- Optional turn timer (auto-draw when time runs out)

**House rules (toggle in the lobby)**
- Stacking +2 / +4 · Seven-O (7 swaps hands, 0 rotates hands) · Jump-In (play an identical card out of turn) · Draw until match

**Helpers**
- 💡 A hint bubble above the pile says what you need ("Play 🟡 Yellow or 4"), playable cards glow and lift, others dim
- 👇 Optional "best card" finger suggestion
- The deck glows when you have no match · current color ring · direction arrows

**Themes (⚙️ Settings, saved on your device)**
- Backgrounds: Sunny · Night Party · Ocean · Candy · Space
- Cards: Classic · Neon · Pastel · Minimal

**Fun stuff**
- Card deal, play and draw animations, color bursts, screen shake on +4, SKIP/REVERSE/UNO/CAUGHT banners, confetti
- Procedural background music (calm in menus, bouncier in game) and 24 synthesized sound effects, including a cartoon boing and a sad trombone
- Chat with quick phrases, chat bubbles over avatars, flying emoji reactions
- Funny bots that trash-talk 😈
- Mobile-friendly layout (portrait and landscape) · keyboard shortcuts: **D** draw · **U** UNO · **P** pass · **C** catch · **Enter** chat

## 📁 Files

| File | What it does |
|---|---|
| `server.js` | HTTP + WebSocket server, rooms, timers, bots |
| `game.js` | Rules engine (authoritative, cheat-proof: players only see their own cards) |
| `bot.js` | Bot AI, move suggestions, bot chatter |
| `public/index.html` | Screens: home, lobby, table, chat |
| `public/style.css` | All styling, card art and animations |
| `public/client.js` | Browser client: rendering, animation queue, input, chat |
| `public/audio.js` | Web Audio music sequencer and sound effects |

*Wild Party uses its own card art and name. It's a fan-made game based on the classic shedding-card rules and is not affiliated with any trademark owner.*
