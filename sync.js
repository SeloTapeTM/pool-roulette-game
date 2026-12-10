// Firebase Realtime Database transport. Each room lives at rooms/<code>; every phone reads and writes it.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import { getDatabase, ref, onValue, runTransaction } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-database.js';

// No sign-in is used, so the database URL is all the SDK needs.
const db = getDatabase(initializeApp({
  databaseURL: 'https://pool-roulette-game-default-rtdb.europe-west1.firebasedatabase.app',
}));

// The database drops empty arrays; put pocketed back.
const fix = room => room && (room.game ? { ...room, game: { ...room.game, pocketed: room.game.pocketed ?? [] } } : room);

export function openRoom(code, onRoom, onStatus) {
  const r = ref(db, 'rooms/' + code);
  let seen = false;
  onValue(ref(db, '.info/connected'), snap => {
    if (snap.val()) seen = true;
    onStatus(snap.val() ? 'online' : seen ? 'offline: changes will sync when you reconnect' : 'connecting…');
  });
  onValue(r, snap => onRoom(fix(snap.val())));
  // fn(room) -> new room. Runs as a transaction, so two phones tapping at once can't overwrite each other.
  return { update: fn => runTransaction(r, room => fn(fix(room))).then(res => fix(res.snapshot.val())) };
}
