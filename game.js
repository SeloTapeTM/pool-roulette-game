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
    ballsEach: state.ballsEach,
    myBalls: playerId == null ? [] : ballsOf(state, playerId),
  };
}
