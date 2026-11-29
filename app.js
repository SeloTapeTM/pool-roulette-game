import { deal, pocket, undo, viewFor, maxBallsEach } from './game.js?v=4';
import { hostRoom, joinRoom } from './sync.js?v=4';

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
let lastPocketed = new Set();
let away = false; // true while browsing home/setup with a game in progress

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
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const li = (text, cls = '') => Object.assign(document.createElement('li'), { textContent: text, className: cls });

// ---------- setup ----------
const hasGame = () => !!((s.mode === 'local' && s.game) || (s.mode === 'host' && s.room) || (s.mode === 'client' && s.me?.name));
function goHome() {
  away = hasGame();
  $('btn-resume').hidden = !away;
  $('btn-host').classList.toggle('tonal', away);
  show('home');
}
function resume() {
  away = false;
  if (s.mode === 'local') return renderReveal(); // falls through to the game when all revealed
  if (s.mode === 'host') return s.game ? renderGame() : renderLobby();
  return s.view ? renderGame() : renderLobby();
}
function openSetup(mode) {
  if (hasGame()) {
    if (!confirm('Start a new game? This ends your current game on this phone.')) return;
    try { localStorage.removeItem(KEY); } catch {}
    location.replace(`${location.pathname}#setup=${mode}`);
    return location.reload();
  }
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
  if (away) return;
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
  if (away) return;
  const v = currentView();
  if (!v) return;
  show('game');
  const nameOf = id => v.players.find(p => p.id === id)?.name ?? 'neutral';
  $('mine-box').hidden = s.mode === 'local';
  renderBalls($('my-balls'), v.myBalls);
  $('players').replaceChildren(...v.players.map(p => {
    const row = li('', 'player' + (p.id === v.winner ? ' won' : p.left === 0 ? ' out' : ''));
    const name = el('span', 'pname', (p.id === v.winner ? '🏆 ' : '') + p.name);
    name.append(el('span', 'sr', ` — ${p.left} left`));
    if (p.id === s.me?.id) name.append(el('span', 'you', ' (you)'));
    const beads = el('span', 'beads');
    beads.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < (v.ballsEach ?? p.left); i++) beads.append(el('i', i < p.left ? '' : 'off'));
    row.append(name, beads);
    return row;
  }));
  $('winner').hidden = !v.winner;
  $('winner').textContent = v.winner ? `🏆 ${nameOf(v.winner)} wins!` : '';
  const pocketed = new Map(v.pocketed.map(x => [x.ball, x.owner]));
  const justSunk = v.pocketed.at(-1)?.ball;
  const animate = justSunk != null && !lastPocketed.has(justSunk) && lastPocketed.size === v.pocketed.length - 1;
  lastPocketed = new Set(pocketed.keys());
  $('table').replaceChildren(...Array.from({ length: 15 }, (_, i) => {
    const n = i + 1;
    const cell = document.createElement('button');
    cell.className = 'cell';
    cell.append(ballEl(n));
    if (pocketed.has(n)) {
      cell.classList.add('pocketed');
      cell.disabled = true;
      const owner = pocketed.get(n);
      cell.append(el('small', owner == null ? 'neutral' : '', nameOf(owner)));
      if (animate && n === justSunk) { const g = ballEl(n); g.classList.add('ghost'); cell.append(g); }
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
document.querySelectorAll('[data-go="home"]').forEach(b => { b.onclick = goHome; });
$('home-link').onclick = e => { e.preventDefault(); goHome(); };
$('btn-resume').onclick = resume;
document.querySelectorAll('[data-leave]').forEach(b => { b.onclick = leave; });

(function boot() {
  const saved = load();
  if (saved) s = { ...s, ...saved };
  const setupMode = location.hash.match(/setup=(host|local)/)?.[1];
  if (setupMode) { history.replaceState(null, '', location.pathname); if (!hasGame()) return openSetup(setupMode); }
  if (s.mode === 'host' && s.room) startHosting();
  if (s.mode === 'client' && s.me?.name) startClient();
  if (hasGame()) return resume();
  if (joinCode) {
    s = { ...s, mode: 'client', code: joinCode, me: { id: uid(), name: '' } };
    $('join-code').textContent = joinCode;
    return show('join');
  }
  show('home');
})();

// home: racked balls (8-ball rack order)
$('rack').replaceChildren(...[[1], [9, 2], [10, 8, 3], [11, 7, 14, 4], [5, 13, 15, 6, 12]].map(row => {
  const r = document.createElement('div');
  r.append(...row.map(ballEl));
  return r;
}));
