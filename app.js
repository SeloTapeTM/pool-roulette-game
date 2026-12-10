import { deal, pocket, undo, viewFor, maxBallsEach } from './game.js?v=6';
import { openRoom } from './sync.js?v=6';

const $ = id => document.getElementById(id);
const COLORS = ['#f7c600', '#1f4fd6', '#d62828', '#5b2a86', '#f77f00', '#13803b', '#7a1f1f', '#111'];
const uid = () => Math.random().toString(36).slice(2, 10);
const roomCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

const joinCode = location.hash.match(/join=([A-Z0-9]+)/i)?.[1]?.toUpperCase() ?? null;
const KEY = `pool-roulette:${joinCode ?? 'main'}:${location.hash.match(/as=(\w+)/)?.[1] ?? ''}`;

// mode: 'local' | 'host' | 'client'. Online, room + game mirror the Firebase copy; host = the phone that created it.
let s = { mode: null, me: null, code: null, room: null, game: null, revealIdx: 0 };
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
  return inGame() ? renderGame() : renderLobby();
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
    connect();
    link.update(r => r ?? s.room);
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
const currentView = () => s.game && viewFor(s.game, s.mode === 'local' ? null : s.me.id);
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
  const apply = g => (msg.type === 'pocket' ? pocket(g, msg.ball) : undo(g));
  if (s.mode !== 'local') return link.update(r => (r?.game ? { ...r, game: apply(r.game) } : r));
  s.game = apply(s.game);
  save();
  renderGame();
}
function newRound() {
  if (!confirm('Deal a new round?')) return;
  if (s.mode !== 'local') return link.update(r => (r?.game ? { ...r, game: deal(r.game.players, r.game.ballsEach) } : r));
  s.game = deal(s.game.players, s.game.ballsEach);
  s.revealIdx = 0;
  save();
  renderReveal();
}

// ---------- online: the room lives in Firebase, every phone reads and writes it ----------
const inGame = () => !!s.game?.players.some(p => p.id === s.me.id);
function connect() { link = openRoom(s.code, onRoom, status); }
function onRoom(room) {
  if (!room) return s.mode === 'client' && status('Room not found. Check the link with the host.');
  s.room = room;
  s.game = room.game ?? null;
  save();
  if (s.game && !inGame()) status('This game is full or already started.');
  inGame() ? renderGame() : renderLobby();
}
function startGame() {
  link.update(r => (r && !r.game ? { ...r, game: deal(r.players, r.ballsEach) } : r));
}
function joinRoomAs() {
  link.update(r => {
    if (!r || r.game) return r;
    const me = r.players.find(p => p.id === s.me.id);
    if (me) me.name = s.me.name;
    else if (r.players.length < r.size) r.players.push({ ...s.me });
    return r;
  }).then(r => { if (r && !r.players.some(p => p.id === s.me.id)) status('This game is full or already started.'); });
}
function submitJoin() {
  s.me.name = $('in-join-name').value.trim().slice(0, 16);
  if (!s.me.name) return $('in-join-name').focus();
  save();
  connect();
  joinRoomAs();
  renderLobby();
}

// ---------- wiring + boot ----------
$('btn-host').onclick = () => openSetup('host');
$('btn-local').onclick = () => openSetup('local');
$('btn-code').onclick = () => { show('enter-code'); $('in-code').focus(); };
$('in-code').oninput = e => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, ''); // room code alphabet
  $('btn-code-go').disabled = e.target.value.length !== 5;
};
$('in-code').onkeydown = e => { if (e.key === 'Enter') $('btn-code-go').click(); };
$('btn-code-go').onclick = () => { location.hash = 'join=' + $('in-code').value; location.reload(); };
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
  if ((s.mode === 'host' && s.room) || (s.mode === 'client' && s.me?.name)) connect();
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
