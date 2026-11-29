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
  assert.equal(v.ballsEach, 2);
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
