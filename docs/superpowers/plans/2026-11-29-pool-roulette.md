# Pool Roulette Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static web app where 15 pool balls are dealt secretly to players, with an online multi-device mode (PeerJS) and a one-phone pass-and-play mode.

**Architecture:** Pure rules in `game.js` (unit-tested with node). PeerJS transport isolated in `sync.js` so it can be swapped for Firebase. `app.js` renders screens from a per-player "view" (never the full owner map) and persists to `localStorage`. The host's device is the authority: it holds full state, applies actions, and sends each client only its own view.

**Tech Stack:** Plain HTML/CSS/JS (ES modules, no build), PeerJS 1.5.4 (unpkg), qrcode-generator 1.4.4 (jsdelivr), Node 24 for tests, `python3 -m http.server` for local serving.

**Spec:** `docs/superpowers/specs/2026-11-29-pool-roulette-design.md`

## Global Constraints

- Players `P`: 2–15. Balls each `B`: 1 to `floor(15 / P)`. Leftover `15 - P*B` balls are neutral and secret.
- Clients must never receive the full `owners` map — only `viewFor(state, theirId)`.
- Pocketed balls reveal their owner name (or "neutral") to everyone.
- Last player with balls left wins. Undo reverts the latest pocket. New round re-deals same players/settings (host only in online mode).
- No build step; files must work served as-is by GitHub Pages.
- Before every commit: run `git config user.email` and confirm it prints `omer.daniel.1999@gmail.com`. If not, stop and tell the user.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Map

| File | Responsibility |
|------|----------------|
| `game.js` | Pure rules: `deal`, `pocket`, `undo`, `ballsOf`, `ballsLeft`, `winner`, `viewFor`, `maxBallsEach`, `BALLS` |
| `game.test.js` | assert-based checks, run with `node game.test.js` |
| `sync.js` | PeerJS: `hostRoom`, `joinRoom` |
| `index.html` | All screens' markup, CDN script tags |
| `style.css` | Mobile-first styles, pool-ball rendering |
| `app.js` | Screen flow, rendering, host/client message handling, localStorage |

---

### Task 1: Game rules

**Files:**
- Create: `game.js`
- Test: `game.test.js`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `BALLS: number[]` = `[1..15]`
  - `maxBallsEach(playerCount: number): number`
  - `deal(players: {id:string,name:string}[], ballsEach: number, rand?: () => number): State` — throws on invalid counts
  - `State = { players, ballsEach, owners: {[ball]: playerId|null}, pocketed: number[] }`
  - `ballsOf(state, playerId): number[]`
  - `ballsLeft(state, playerId): number`
  - `pocket(state, ball): State` (no-op if invalid, already pocketed, or game won)
  - `undo(state): State`
  - `winner(state): playerId|null`
  - `viewFor(state, playerId|null): View` where `View = { players:[{id,name,left}], pocketed:[{ball,owner}], winner, myBalls:number[] }`

- [ ] **Step 1: Write the failing test** — create `game.test.js`:

```js
import assert from 'node:assert/strict';
import { BALLS, maxBallsEach, deal, ballsOf, ballsLeft, pocket, undo, winner, viewFor } from './game.js';

const four = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }];

// deal: right counts, no duplicates, leftovers neutral
{
  const s = deal(four, 3);
  for (const p of four) assert.equal(ballsOf(s, p.id).length, 3);
  const owned = BALLS.filter(b => s.owners[b] !== null);
  assert.equal(owned.length, 12);
  assert.equal(BALLS.filter(b => s.owners[b] === null).length, 3);
  assert.deepEqual(s.pocketed, []);
}
assert.equal(maxBallsEach(4), 3);
assert.equal(maxBallsEach(2), 7);
assert.throws(() => deal(four, 4));
assert.throws(() => deal(four, 0));
assert.throws(() => deal([four[0]], 1));

// fixed state: a={1,2} b={3,4} c={5,6}, rest neutral
const owners = Object.fromEntries(BALLS.map(b => [b, null]));
Object.assign(owners, { 1: 'a', 2: 'a', 3: 'b', 4: 'b', 5: 'c', 6: 'c' });
let s = { players: four.slice(0, 3), ballsEach: 2, owners, pocketed: [] };

s = pocket(s, 1);
assert.equal(ballsLeft(s, 'a'), 1);
assert.equal(pocket(s, 1), s, 'pocketing twice is a no-op');
assert.equal(pocket(s, 99), s, 'invalid ball is a no-op');
s = pocket(s, 7); // neutral
assert.deepEqual(['a', 'b', 'c'].map(id => ballsLeft(s, id)), [1, 2, 2]);
s = pocket(s, 2);
assert.equal(ballsLeft(s, 'a'), 0);
assert.equal(winner(s), null, 'b and c still alive');
s = undo(s);
assert.equal(ballsLeft(s, 'a'), 1);
assert.deepEqual(s.pocketed, [1, 7]);
s = pocket(pocket(pocket(s, 2), 3), 4);
assert.equal(winner(s), 'c');
assert.equal(pocket(s, 5), s, 'no pocketing after a win');

// viewFor: own balls only, owners revealed only for pocketed balls
{
  const fresh = { ...s, pocketed: [] };
  const v = viewFor(fresh, 'b');
  assert.deepEqual(v.myBalls, [3, 4]);
  assert.equal('owners' in v, false);
  assert.deepEqual(v.pocketed, []);
  assert.deepEqual(v.players.map(p => p.left), [2, 2, 2]);
  const v2 = viewFor(pocket(fresh, 5), null);
  assert.deepEqual(v2.myBalls, []);
  assert.deepEqual(v2.pocketed, [{ ball: 5, owner: 'c' }]);
  // survives JSON round-trip (localStorage / network)
  const rt = JSON.parse(JSON.stringify(fresh));
  assert.deepEqual(ballsOf(rt, 'b'), [3, 4]);
}

console.log('game.test.js: all passed');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node game.test.js`
Expected: FAIL — `Cannot find module '.../game.js'`

- [ ] **Step 3: Write implementation** — create `game.js`:

```js
// Pure game rules. No DOM, no network.
export const BALLS = Array.from({ length: 15 }, (_, i) => i + 1);

export const maxBallsEach = playerCount => Math.floor(15 / playerCount);

function shuffle(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function deal(players, ballsEach, rand = Math.random) {
  const n = players.length;
  if (n < 2 || n > 15) throw new Error('players must be 2-15');
  if (ballsEach < 1 || ballsEach > maxBallsEach(n)) throw new Error(`balls each must be 1-${maxBallsEach(n)}`);
  const shuffled = shuffle(BALLS, rand);
  const owners = Object.fromEntries(BALLS.map(b => [b, null]));
  players.forEach((p, i) => {
    for (const b of shuffled.slice(i * ballsEach, (i + 1) * ballsEach)) owners[b] = p.id;
  });
  return { players, ballsEach, owners, pocketed: [] };
}

export const ballsOf = (state, playerId) => BALLS.filter(b => state.owners[b] === playerId);

export const ballsLeft = (state, playerId) =>
  ballsOf(state, playerId).filter(b => !state.pocketed.includes(b)).length;

export function winner(state) {
  const alive = state.players.filter(p => ballsLeft(state, p.id) > 0);
  return alive.length === 1 ? alive[0].id : null;
}

export function pocket(state, ball) {
  if (!BALLS.includes(ball) || state.pocketed.includes(ball) || winner(state)) return state;
  return { ...state, pocketed: [...state.pocketed, ball] };
}

export const undo = state => ({ ...state, pocketed: state.pocketed.slice(0, -1) });

// Everything a given player may see. Never includes owners of unpocketed balls.
export function viewFor(state, playerId) {
  return {
    players: state.players.map(p => ({ id: p.id, name: p.name, left: ballsLeft(state, p.id) })),
    pocketed: state.pocketed.map(b => ({ ball: b, owner: state.owners[b] })),
    winner: winner(state),
    myBalls: playerId == null ? [] : ballsOf(state, playerId),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node game.test.js`
Expected: `game.test.js: all passed`

- [ ] **Step 5: Commit** (check `git config user.email` = `omer.daniel.1999@gmail.com` first)

```bash
git add game.js game.test.js
git commit -m "Add game rules with tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: PeerJS transport

**Files:**
- Create: `sync.js`

**Interfaces:**
- Consumes: global `Peer` from PeerJS CDN script (loaded in `index.html`, Task 3)
- Produces:
  - `hostRoom(code: string, onMessage: (playerId, msg) => void, onStatus: (text) => void): { send(playerId, msg): void }`
    - Emits `onMessage(playerId, {type:'hello'})` each time a client connection opens (first join or reconnect).
  - `joinRoom(code: string, playerId: string, onMessage: (msg) => void, onStatus: (text) => void): { send(msg): boolean }`
    - `send` returns `false` when not connected.
  - Status strings: `'online'`, `'connecting…'`, `'waiting for host…'`, `'error: <type>'`.

No unit test: PeerJS needs a browser + signaling server. Verified manually in Task 3.

- [ ] **Step 1: Write `sync.js`**

```js
// PeerJS transport. The only file to replace when moving to Firebase.
/* global Peer */
const PREFIX = 'pool-roulette-v1-';

export function hostRoom(code, onMessage, onStatus) {
  const conns = new Map(); // playerId -> DataConnection
  let peer;

  function start() {
    onStatus('connecting…');
    peer = new Peer(PREFIX + code);
    peer.on('open', () => onStatus('online'));
    peer.on('connection', conn => {
      const pid = conn.metadata?.playerId;
      if (!pid) return conn.close();
      conn.on('open', () => { conns.set(pid, conn); onMessage(pid, { type: 'hello' }); });
      conn.on('data', msg => onMessage(pid, msg));
      conn.on('close', () => { if (conns.get(pid) === conn) conns.delete(pid); });
    });
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', err => {
      onStatus('error: ' + err.type);
      // After a host reload the server may still hold our old id for a while.
      if (err.type === 'unavailable-id') setTimeout(() => { peer.destroy(); start(); }, 3000);
    });
  }

  start();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && peer.disconnected && !peer.destroyed) peer.reconnect();
  });
  return { send(pid, msg) { const c = conns.get(pid); if (c?.open) c.send(msg); } };
}

export function joinRoom(code, playerId, onMessage, onStatus) {
  const peer = new Peer();
  let conn = null;
  let timer = null;

  function connect() {
    clearTimeout(timer);
    if (peer.disconnected) { peer.reconnect(); return retry(); }
    onStatus('connecting…');
    conn = peer.connect(PREFIX + code, { metadata: { playerId }, reliable: true });
    conn.on('open', () => onStatus('online'));
    conn.on('data', onMessage);
    conn.on('close', retry);
  }
  function retry() {
    onStatus('waiting for host…');
    clearTimeout(timer);
    timer = setTimeout(connect, 3000);
  }

  peer.on('open', connect);
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  peer.on('error', err => (err.type === 'peer-unavailable' ? retry() : onStatus('error: ' + err.type)));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !conn?.open && peer.open) connect();
  });
  return { send(msg) { if (conn?.open) { conn.send(msg); return true; } return false; } };
}
```

- [ ] **Step 2: Syntax check**

Run: `node --check sync.js`
Expected: no output, exit 0

- [ ] **Step 3: Commit** (check email first)

```bash
git add sync.js
git commit -m "Add PeerJS transport

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Screens, both modes, persistence

**Files:**
- Create: `index.html`, `style.css`, `app.js`

**Interfaces:**
- Consumes: everything from Task 1 (`deal`, `pocket`, `undo`, `viewFor`, `maxBallsEach`) and Task 2 (`hostRoom`, `joinRoom`); globals `Peer`, `qrcode`.
- Produces: the app. Message protocol:
  - client → host: `{type:'join', name}`, `{type:'pocket', ball}`, `{type:'undo'}`
  - host → client: `{type:'lobby', size, players}`, `{type:'state', view}`, `{type:'full'}`
- localStorage key: `pool-roulette:<joinCode|main>:<as>` where `as` comes from an optional `&as=N` in the hash (lets several tabs in one browser act as different devices during local testing).

- [ ] **Step 1: Create `index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pool Roulette</title>
  <link rel="stylesheet" href="style.css">
  <script src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>
  <script type="module" src="app.js"></script>
</head>
<body>
<main>
  <h1>🎱 Pool Roulette</h1>
  <p id="status" class="status" hidden></p>

  <section id="home" hidden>
    <button id="btn-host">Host online game</button>
    <button id="btn-local">One phone (pass &amp; play)</button>
  </section>

  <section id="setup" hidden>
    <label>Players <input id="in-players" type="number" inputmode="numeric" min="2" max="15" value="3"></label>
    <label>Balls each <input id="in-balls" type="number" inputmode="numeric" min="1" value="5"></label>
    <p id="balls-hint" class="hint"></p>
    <div id="names"></div>
    <button id="btn-setup-go">Continue</button>
    <button class="link" data-go="home">Back</button>
  </section>

  <section id="join" hidden>
    <p>Joining room <b id="join-code"></b></p>
    <label>Your name <input id="in-join-name" maxlength="16" autocomplete="off"></label>
    <button id="btn-join">Join</button>
  </section>

  <section id="lobby" hidden>
    <p>Room <b id="lobby-code"></b> · <span id="lobby-count"></span></p>
    <div id="host-box">
      <div id="qr"></div>
      <a id="invite-link"></a>
      <button id="btn-share">Share invite link</button>
    </div>
    <ul id="lobby-players"></ul>
    <button id="btn-start" disabled>Start game</button>
    <p id="lobby-wait" class="hint">Waiting for the host to start…</p>
    <button class="link" data-leave>Leave</button>
  </section>

  <section id="reveal" hidden>
    <p id="reveal-title" class="big"></p>
    <div id="reveal-balls" class="balls"></div>
    <button id="btn-reveal"></button>
  </section>

  <section id="game" hidden>
    <div id="mine-box">
      <h2>Your balls</h2>
      <div id="my-balls" class="balls"></div>
    </div>
    <p id="winner" class="winner" hidden></p>
    <h2>Players</h2>
    <ul id="players"></ul>
    <h2>Table <small>tap a ball when it's pocketed</small></h2>
    <div id="table" class="table"></div>
    <div class="row">
      <button id="btn-undo">Undo</button>
      <button id="btn-new">New round</button>
    </div>
    <button class="link" data-leave>Leave game</button>
  </section>
</main>
</body>
</html>
```

- [ ] **Step 2: Create `style.css`**

```css
:root { --bg: #0b3d2e; --card: #0f5040; --fg: #f5f5f0; --muted: #a9c4b8; --accent: #f7c600; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.4 system-ui, sans-serif; }
main { max-width: 32rem; margin: 0 auto; padding: 1rem; }
h1 { text-align: center; margin: .5rem 0 1rem; }
h2 { font-size: 1.1rem; margin: 1rem 0 .25rem; }
section, #host-box, #names { display: flex; flex-direction: column; gap: .75rem; }
button { font: inherit; font-weight: 600; padding: .8rem 1rem; border: 0; border-radius: .6rem; background: var(--accent); color: #111; }
button:disabled { opacity: .4; }
button.link { background: none; color: var(--muted); text-decoration: underline; font-weight: 400; }
input { font: inherit; padding: .6rem; border-radius: .5rem; border: 1px solid #2c6b58; width: 100%; }
label { display: flex; flex-direction: column; gap: .25rem; }
.hint, small { color: var(--muted); }
.big { font-size: 1.3rem; text-align: center; }
.status { background: #7a1f1f; padding: .5rem; border-radius: .5rem; text-align: center; }
ul { margin: 0; padding-left: 1.2rem; }
li.out { text-decoration: line-through; color: var(--muted); }
li.won { color: var(--accent); font-weight: 700; }
.winner { font-size: 1.4rem; text-align: center; color: var(--accent); }
.row { display: flex; gap: .5rem; }
.row button { flex: 1; }
#qr { background: #fff; padding: .5rem; border-radius: .5rem; align-self: center; }
#qr svg { display: block; width: 220px; height: 220px; }
#invite-link { color: var(--accent); word-break: break-all; text-align: center; }

.balls { display: flex; flex-wrap: wrap; gap: .5rem; justify-content: center; }
.ball { --c: #111; width: 3rem; height: 3rem; border-radius: 50%; display: inline-grid; place-items: center;
  background: var(--c); box-shadow: inset -4px -4px 8px rgba(0,0,0,.35); }
.ball.stripe { background: linear-gradient(#fff 0 25%, var(--c) 25% 75%, #fff 75%); }
.ball > span { width: 1.5rem; height: 1.5rem; border-radius: 50%; background: #fff; color: #111;
  display: grid; place-items: center; font-size: .85rem; font-weight: 700; }
#my-balls .ball, #reveal-balls .ball { width: 4rem; height: 4rem; }

.table { display: grid; grid-template-columns: repeat(5, 1fr); gap: .4rem; }
.cell { background: var(--card); color: var(--fg); padding: .4rem .2rem; display: flex; flex-direction: column; align-items: center; gap: .2rem; min-width: 0; }
.cell:disabled { opacity: 1; }
.cell.pocketed .ball { opacity: .35; }
.cell small { font-size: .7rem; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); }
```

- [ ] **Step 3: Create `app.js`**

```js
import { deal, pocket, undo, viewFor, maxBallsEach } from './game.js';
import { hostRoom, joinRoom } from './sync.js';

const $ = id => document.getElementById(id);
const COLORS = ['#f7c600', '#1f4fd6', '#d62828', '#5b2a86', '#f77f00', '#13803b', '#7a1f1f', '#111'];
const uid = () => Math.random().toString(36).slice(2, 10);
const roomCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

const joinCode = location.hash.match(/join=([A-Z0-9]+)/i)?.[1]?.toUpperCase() ?? null;
const KEY = `pool-roulette:${joinCode ?? 'main'}:${location.hash.match(/as=(\w+)/)?.[1] ?? ''}`;

// mode: 'local' | 'host' | 'client'. game = full state (local/host only). view = client's latest view.
let s = { mode: null, me: null, code: null, room: null, game: null, view: null, revealIdx: 0 };
let link = null;
let setupMode = null;
let revealed = false;

function save() { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
function leave() {
  if (!confirm('Leave this game?')) return;
  try { localStorage.removeItem(KEY); } catch {}
  location.href = location.pathname;
}
function show(id) { for (const sec of document.querySelectorAll('main > section')) sec.hidden = sec.id !== id; }
function status(text) { $('status').hidden = !text || text === 'online'; $('status').textContent = text; }

function ballEl(n) {
  const el = document.createElement('span');
  el.className = 'ball' + (n > 8 ? ' stripe' : '');
  el.style.setProperty('--c', COLORS[(n - 1) % 8]);
  el.innerHTML = `<span>${n}</span>`;
  return el;
}
const renderBalls = (box, balls) => box.replaceChildren(...balls.map(ballEl));
const li = (text, cls = '') => Object.assign(document.createElement('li'), { textContent: text, className: cls });

// ---------- setup ----------
function openSetup(mode) {
  setupMode = mode;
  $('names').replaceChildren();
  renderSetup();
  show('setup');
}
function renderSetup() {
  const P = clamp(+$('in-players').value, 2, 15);
  const max = maxBallsEach(P);
  $('in-balls').max = max;
  if (+$('in-balls').value > max) $('in-balls').value = max;
  const B = clamp(+$('in-balls').value, 1, max);
  $('balls-hint').textContent = `Up to ${max} each · ${15 - P * B} neutral ball(s)`;
  const names = $('names');
  const count = setupMode === 'local' ? P : 1;
  while (names.children.length > count) names.lastChild.remove();
  while (names.children.length < count) {
    const inp = document.createElement('input');
    inp.maxLength = 16;
    inp.placeholder = setupMode === 'local' ? `Player ${names.children.length + 1} name` : 'Your name';
    names.append(inp);
  }
}
function submitSetup() {
  const P = clamp(+$('in-players').value, 2, 15);
  const B = clamp(+$('in-balls').value, 1, maxBallsEach(P));
  const names = [...$('names').children].map((inp, i) =>
    inp.value.trim() || (setupMode === 'local' ? `Player ${i + 1}` : 'Host'));
  if (setupMode === 'local') {
    s = { ...s, mode: 'local', game: deal(names.map(name => ({ id: uid(), name })), B), revealIdx: 0 };
    save();
    renderReveal();
  } else {
    s.mode = 'host';
    s.code = roomCode();
    s.me = { id: uid(), name: names[0] };
    s.room = { size: P, ballsEach: B, players: [s.me] };
    save();
    startHosting();
    renderLobby();
  }
}

// ---------- pass & play reveal ----------
function renderReveal() {
  const p = s.game.players[s.revealIdx];
  if (!p) return renderGame();
  show('reveal');
  revealed = false;
  $('reveal-title').textContent = `Pass the phone to ${p.name}`;
  $('reveal-balls').replaceChildren();
  $('btn-reveal').textContent = `I'm ${p.name} — show my balls`;
}
function onRevealClick() {
  const p = s.game.players[s.revealIdx];
  if (!revealed) {
    revealed = true;
    $('reveal-title').textContent = `${p.name}, your balls (remember them or take a pic):`;
    renderBalls($('reveal-balls'), viewFor(s.game, p.id).myBalls);
    $('btn-reveal').textContent = 'Hide & pass on';
  } else {
    s.revealIdx++;
    save();
    renderReveal();
  }
}

// ---------- lobby ----------
const inviteUrl = () => `${location.origin}${location.pathname}#join=${s.code}`;
function renderLobby() {
  show('lobby');
  const r = s.room ?? { size: '?', players: [] };
  const host = s.mode === 'host';
  $('lobby-code').textContent = s.code;
  $('lobby-count').textContent = `${r.players.length}/${r.size} players`;
  $('lobby-players').replaceChildren(...r.players.map(p => li(p.name + (p.id === s.me.id ? ' (you)' : ''))));
  $('host-box').hidden = $('btn-start').hidden = !host;
  $('lobby-wait').hidden = host;
  if (host) {
    const url = inviteUrl();
    $('invite-link').href = url;
    $('invite-link').textContent = url;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2 });
    $('btn-start').disabled = r.players.length !== r.size;
  }
}
async function share() {
  const url = inviteUrl();
  try {
    if (navigator.share) await navigator.share({ title: 'Pool Roulette', url });
    else { await navigator.clipboard.writeText(url); alert('Invite link copied'); }
  } catch { /* user cancelled or insecure context: link is visible on screen anyway */ }
}

// ---------- game screen ----------
const currentView = () => (s.mode === 'client' ? s.view : viewFor(s.game, s.mode === 'host' ? s.me.id : null));
function renderGame() {
  const v = currentView();
  if (!v) return;
  show('game');
  const nameOf = id => v.players.find(p => p.id === id)?.name ?? 'neutral';
  $('mine-box').hidden = s.mode === 'local';
  renderBalls($('my-balls'), v.myBalls);
  $('players').replaceChildren(...v.players.map(p =>
    li(`${p.name}${p.id === s.me?.id ? ' (you)' : ''} — ${p.left} left`,
       p.id === v.winner ? 'won' : p.left === 0 ? 'out' : '')));
  $('winner').hidden = !v.winner;
  $('winner').textContent = v.winner ? `🏆 ${nameOf(v.winner)} wins!` : '';
  const pocketed = new Map(v.pocketed.map(x => [x.ball, x.owner]));
  $('table').replaceChildren(...Array.from({ length: 15 }, (_, i) => {
    const n = i + 1;
    const cell = document.createElement('button');
    cell.className = 'cell';
    cell.append(ballEl(n));
    if (pocketed.has(n)) {
      cell.classList.add('pocketed');
      cell.disabled = true;
      cell.append(Object.assign(document.createElement('small'), { textContent: nameOf(pocketed.get(n)) }));
    } else {
      cell.disabled = !!v.winner;
      cell.onclick = () => { if (confirm(`Ball ${n} was pocketed?`)) act({ type: 'pocket', ball: n }); };
    }
    return cell;
  }));
  $('btn-undo').disabled = v.pocketed.length === 0;
  $('btn-new').hidden = s.mode === 'client';
}
function act(msg) {
  if (s.mode === 'client') {
    if (!link.send(msg)) alert('Not connected to the host right now. Ask the host to open the game, then try again.');
    return;
  }
  if (msg.type === 'pocket') s.game = pocket(s.game, msg.ball);
  if (msg.type === 'undo') s.game = undo(s.game);
  save();
  renderGame();
  if (s.mode === 'host') broadcastState();
}
function newRound() {
  if (!confirm('Deal a new round?')) return;
  s.game = deal(s.game.players, s.game.ballsEach);
  s.revealIdx = 0;
  save();
  if (s.mode === 'local') return renderReveal();
  broadcastState();
  renderGame();
}

// ---------- host ----------
const lobbyMsg = () => ({ type: 'lobby', size: s.room.size, players: s.room.players });
const sendState = pid => link.send(pid, { type: 'state', view: viewFor(s.game, pid) });
const others = list => list.filter(p => p.id !== s.me.id);
function broadcastLobby() { for (const p of others(s.room.players)) link.send(p.id, lobbyMsg()); }
function broadcastState() { for (const p of others(s.game.players)) sendState(p.id); }
function startHosting() { link = hostRoom(s.code, onHostMessage, status); }
function onHostMessage(pid, msg) {
  const inGame = s.game?.players.some(p => p.id === pid);
  if (msg.type === 'hello') {
    if (!s.game) link.send(pid, lobbyMsg());
    else if (inGame) sendState(pid);
    else link.send(pid, { type: 'full' });
  } else if (msg.type === 'join' && !s.game) {
    const name = String(msg.name ?? '').trim().slice(0, 16) || 'Player';
    const existing = s.room.players.find(p => p.id === pid);
    if (existing) existing.name = name;
    else if (s.room.players.length < s.room.size) s.room.players.push({ id: pid, name });
    else return link.send(pid, { type: 'full' });
    save();
    renderLobby();
    broadcastLobby();
  } else if (inGame && (msg.type === 'pocket' || msg.type === 'undo')) {
    act({ type: msg.type, ball: Number(msg.ball) });
  }
}
function startGame() {
  s.game = deal(s.room.players, s.room.ballsEach);
  save();
  broadcastState();
  renderGame();
}

// ---------- client ----------
function startClient() { link = joinRoom(s.code, s.me.id, onClientMessage, status); }
function onClientMessage(msg) {
  if (msg.type === 'lobby') {
    s.room = msg;
    if (!msg.players.some(p => p.id === s.me.id)) link.send({ type: 'join', name: s.me.name });
    save();
    if (!s.view) renderLobby();
  } else if (msg.type === 'state') {
    s.view = msg.view;
    save();
    renderGame();
  } else if (msg.type === 'full') {
    status('This game is full or already started.');
  }
}
function submitJoin() {
  s.me.name = $('in-join-name').value.trim().slice(0, 16);
  if (!s.me.name) return $('in-join-name').focus();
  save();
  startClient();
  renderLobby();
}

// ---------- wiring + boot ----------
$('btn-host').onclick = () => openSetup('host');
$('btn-local').onclick = () => openSetup('local');
$('in-players').oninput = $('in-balls').oninput = renderSetup;
$('btn-setup-go').onclick = submitSetup;
$('btn-join').onclick = submitJoin;
$('btn-share').onclick = share;
$('btn-start').onclick = startGame;
$('btn-reveal').onclick = onRevealClick;
$('btn-undo').onclick = () => { if (confirm('Undo the last pocketed ball?')) act({ type: 'undo' }); };
$('btn-new').onclick = newRound;
document.querySelectorAll('[data-go="home"]').forEach(b => { b.onclick = () => show('home'); });
document.querySelectorAll('[data-leave]').forEach(b => { b.onclick = leave; });

(function boot() {
  const saved = load();
  if (saved) s = { ...s, ...saved };
  if (s.mode === 'local' && s.game) return renderReveal(); // renderReveal falls through to the game when all revealed
  if (s.mode === 'host' && s.room) { startHosting(); return s.game ? renderGame() : renderLobby(); }
  if (s.mode === 'client' && s.me?.name) { startClient(); return s.view ? renderGame() : renderLobby(); }
  if (joinCode) {
    s = { ...s, mode: 'client', code: joinCode, me: { id: uid(), name: '' } };
    $('join-code').textContent = joinCode;
    return show('join');
  }
  show('home');
})();
```

- [ ] **Step 4: Static checks**

Run: `node --check app.js && node game.test.js`
Expected: `game.test.js: all passed`

- [ ] **Step 5: Manual test — pass & play**

Run: `python3 -m http.server 8000` (in the project folder), open `http://localhost:8000`.
1. One phone → Players 3, Balls 5 → hint says `0 neutral` → names A, B, C → Continue.
2. "Pass the phone to A" → show → 5 balls → Hide → repeat for B, C. Together the three sets are 1–15 with no repeats.
3. Game screen: no "Your balls" box; players show `5 left`.
4. Tap ball 1 → confirm → cell shows owner name; that player shows `4 left`.
5. Undo → ball 1 back. Refresh page → same game restored.
6. Leave game → home screen.

- [ ] **Step 6: Manual test — online, one browser**

1. Tab 1: Host online game → Players 3, Balls 4 → name Host → lobby shows QR, link, `1/3 players`, Start disabled.
2. Tab 2: open invite link with `&as=2` appended → name Dan → Join. Tab 1 shows `2/3`.
3. Tab 3: invite link + `&as=3` → name Mia → Join. Start enables in tab 1.
4. Start → each tab shows 4 different balls of its own; players list shows `4 left` each; 3 balls are neutral.
5. In tab 2 tap a ball → all tabs show it pocketed with owner (or "neutral") and updated counts.
6. Tab 3 Undo → all tabs revert.
7. Refresh tab 2 → same balls, reconnects. Refresh tab 1 (host) → after up to a few seconds, tabs 2/3 reconnect (status bar disappears) and pocketing works again.
8. Pocket until one player remains → `🏆 <name> wins!` on all tabs; table disabled. New round (tab 1) → fresh deal everywhere.

- [ ] **Step 7: Commit** (check email first)

```bash
git add index.html style.css app.js
git commit -m "Add screens: online lobby, pass-and-play, game table

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Phone test (user)

- [ ] **Step 1:** Find the laptop IP: `ipconfig getifaddr en0`
- [ ] **Step 2:** On phones on the same Wi-Fi, open `http://<ip>:8000`, host on one phone, scan the QR with others.
  Note: on plain `http` the Share button falls back to copying, which may be blocked; the QR and on-screen link still work. GitHub Pages is `https`, so Share works there.
- [ ] **Step 3:** Lock the host phone for 30 s mid-game, unlock, reopen the tab → others reconnect.
