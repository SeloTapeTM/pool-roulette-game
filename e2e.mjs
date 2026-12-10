// Drives headless Chrome over CDP: online 3-player game + pass-and-play.
import assert from 'node:assert/strict';
const BASE = 'http://localhost:8000/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function tab(url) {
  const t = await (await fetch('http://localhost:9222/json/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(); const logs = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR ' + m.params.args.map(a => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  // auto-accept confirm/alert on every load
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.confirm=()=>true; window.alert=m=>console.log("ALERT",m);' });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(expr + ' -> ' + r.result.exceptionDetails.exception?.description);
    return r.result?.result?.value;
  };
  const go = async u => { await send('Page.navigate', { url: u }); await sleep(800); };
  const waitFor = async (expr, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = await ev(expr); if (v) return v; } catch {} await sleep(250); }
    throw new Error('timeout: ' + expr + '\nlogs: ' + logs.join('\n'));
  };
  await go(url);
  return { ev, go, waitFor, logs, send };
}

const balls = sel => `[...document.querySelectorAll('${sel} .ball')].map(b=>+b.textContent)`;
const visible = id => `!document.getElementById('${id}').hidden`;

// ---- online ----
const host = await tab(BASE);
await host.ev(`document.getElementById('btn-host').click()`);
await host.ev(`(()=>{const p=document.getElementById('in-players');p.value=3;p.dispatchEvent(new Event('input'));
  const b=document.getElementById('in-balls');b.value=4;b.dispatchEvent(new Event('input'));
  document.querySelector('#names input').value='Host'; document.getElementById('btn-setup-go').click()})()`);
const code = await host.waitFor(`document.getElementById('lobby-code').textContent`);
assert.ok(await host.ev(`!!document.querySelector('#qr svg')`), 'QR rendered');
console.log('room', code);

const join = async (name, as) => {
  const t = await tab(`${BASE}#join=${code}&as=${as}`);
  await t.waitFor(visible('join'));
  await t.ev(`document.getElementById('in-join-name').value='${name}'; document.getElementById('btn-join').click()`);
  return t;
};
const dan = await join('Dan', 2);
await host.waitFor(`document.getElementById('lobby-count').textContent.startsWith('2/3')`, 30000);
const mia = await tab(`${BASE}#as=3`);
await mia.waitFor(visible('home'));
await mia.ev(`document.getElementById('btn-code').click(); const i=document.getElementById('in-code');
  i.value='${code.toLowerCase()}'; i.dispatchEvent(new Event('input')); document.getElementById('btn-code-go').click()`);
await mia.waitFor(visible('join'));
assert.equal(await mia.ev(`document.getElementById('join-code').textContent`), code, 'joined by typed code');
await mia.ev(`document.getElementById('in-join-name').value='Mia'; document.getElementById('btn-join').click()`);
await host.waitFor(`!document.getElementById('btn-start').disabled`, 30000);
console.log('lobby full');
await host.ev(`document.getElementById('btn-start').click()`);

const tabs = { host, dan, mia };
const mine = {};
for (const [n, t] of Object.entries(tabs)) {
  await t.waitFor(`document.querySelectorAll('#my-balls .ball').length===4`);
  mine[n] = await t.ev(balls('#my-balls'));
}
const all = Object.values(mine).flat();
assert.equal(new Set(all).size, 12, 'disjoint 12 balls: ' + JSON.stringify(mine));
console.log('dealt', mine);


// dan pockets one of mia's balls
const b = mine.mia[0];
await dan.ev(`document.querySelectorAll('#table .cell')[${b - 1}].click()`);
for (const t of Object.values(tabs)) {
  await t.waitFor(`document.querySelectorAll('#table .cell')[${b - 1}].textContent.includes('Mia')`);
  await t.waitFor(`document.getElementById('players').textContent.includes('Mia — 3 left')`);
}
console.log('pocket synced');
await mia.ev(`document.getElementById('btn-undo').click()`);
await host.waitFor(`document.getElementById('players').textContent.includes('Mia — 4 left')`);
console.log('undo synced');

// host reload -> game restored from the database, actions still work
await host.go(BASE);
await host.waitFor(visible('game'));
assert.deepEqual(await host.ev(balls('#my-balls')), mine.host, 'host restored');
const c2 = mine.dan[0];
await mia.ev(`document.querySelectorAll('#table .cell')[${c2 - 1}].click()`);
// mia may be reconnecting: retry the click until host sees it
await host.waitFor(`(()=>{const ok=document.getElementById('players').textContent.includes('Dan — 3 left'); return ok})()`, 30000)
  .catch(async () => { await mia.ev(`document.querySelectorAll('#table .cell')[${c2 - 1}].click()`); return host.waitFor(`document.getElementById('players').textContent.includes('Dan — 3 left')`, 30000); });
console.log('reconnect after host reload OK');

// play to a win: pocket all of host's and dan's remaining balls
for (const n of [...mine.host, ...mine.dan.slice(1)]) await host.ev(`document.querySelectorAll('#table .cell')[${n - 1}].click()`);
for (const t of Object.values(tabs)) await t.waitFor(`document.getElementById('winner').textContent.includes('Mia wins')`);
console.log('winner synced');
await host.ev(`document.getElementById('btn-new').click()`);
await dan.waitFor(`document.getElementById('players').textContent.includes('Dan — 4 left')`);
assert.ok(await dan.ev(`document.getElementById('btn-new').hidden`), 'client has no New round');
console.log('new round synced');

// host phone gone (locked/closed): guests keep playing through the database
await host.send('Page.close');
const d = await dan.ev(`[...document.querySelectorAll('#table .cell:not(.pocketed)')].map(c=>+c.textContent)[0]`);
await dan.ev(`document.querySelectorAll('#table .cell')[${d - 1}].click()`);
await mia.waitFor(`document.querySelectorAll('#table .cell')[${d - 1}].classList.contains('pocketed')`);
console.log('play continues with host gone');

// ---- pass & play ----
const local = await tab(BASE + '#as=local');
await local.ev(`document.getElementById('btn-local').click()`);
await local.ev(`(()=>{const p=document.getElementById('in-players');p.value=3;p.dispatchEvent(new Event('input'));
  const b=document.getElementById('in-balls');b.value=5;b.dispatchEvent(new Event('input'));
  document.getElementById('btn-setup-go').click()})()`);
const seen = [];
for (let i = 0; i < 3; i++) {
  await local.waitFor(visible('reveal'));
  assert.equal((await local.ev(balls('#reveal-balls'))).length, 0, 'hidden before tap');
  await local.ev(`document.getElementById('btn-reveal').click()`);
  seen.push(...await local.ev(balls('#reveal-balls')));
  await local.ev(`document.getElementById('btn-reveal').click()`);
}
assert.equal(new Set(seen).size, 15, 'pass&play covers 1-15');
await local.waitFor(visible('game'));
assert.ok(await local.ev(`document.getElementById('mine-box').hidden`));
await local.ev(`document.querySelectorAll('#table .cell')[0].click()`);
await local.go(BASE + '#as=local');
await local.waitFor(`document.querySelectorAll('#table .cell.pocketed').length===1`);
console.log('pass&play OK, persisted across reload');

const errs = Object.values({ ...tabs, local }).flatMap(t => t.logs);
console.log('page errors:', errs.length ? errs : 'none');
process.exit(0);
