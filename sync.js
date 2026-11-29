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
