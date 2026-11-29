# Pool Roulette — Design

Date: 2026-11-29

## Goal

A static web app (hosted on GitHub Pages) for a pool game among friends: the 15
balls are dealt secretly to players; each player tries to pocket the other
players' balls. Each player knows only their own balls.

## Rules

- Settings: number of players `P` (2–15) and balls per player `B`
  (1 to `floor(15 / P)`).
- Balls 1–15 are shuffled; each player gets `B` balls. The remaining
  `15 - P*B` balls are **neutral**. Nobody knows which balls are neutral.
- When a ball is pocketed, anyone taps it in the app. Its owner (or "neutral")
  is then revealed to everyone. Revealing ownership after pocketing is intended.
- A player with 0 balls left is **out**. The last player with balls left
  **wins** (balls are pocketed one at a time, so a winner is always decided
  the moment the second-to-last player goes out).
- **Undo** reverts the most recent pocket.
- **New round** re-deals with the same players and settings.

## Modes

### Online (multi-device)

1. Host opens the site → "Host game" → enters name, `P`, `B`.
2. Lobby shows a room code, invite link (`…/#join=CODE`) and a QR code of it,
   plus the list of joined players.
3. Friends open the link / scan → enter name → join lobby.
4. Host taps **Start** when exactly `P` players (including host) are in.
5. Host deals and sends each player **only their own balls**.

### Pass-and-play (one device)

1. "One phone" → enter `P`, `B`, and `P` names.
2. For each player in turn: "Pass to <name>" → tap to reveal balls → tap to
   hide → next player.
3. Then the shared game screen runs on that phone.

## Game screen (both modes)

- **Your balls** (online only; drawn as pool balls with standard colors,
  stripes for 9–15).
- **Players**: name, balls left (count only), "out" / "winner" badges.
- **Table**: all 15 balls. Unpocketed balls are tappable → confirm →
  marked pocketed and labeled with owner name or "neutral".
- Undo and New round buttons (online: host only for New round; anyone can
  pocket and undo).

## Architecture

Plain HTML/CSS/JS, no build step. ES modules.

| File | Responsibility |
|------|----------------|
| `index.html` | Markup for all screens; loads CDN libs + `app.js` |
| `style.css` | Styles, mobile-first |
| `game.js` | Pure rules: `deal`, `pocket`, `undo`, `status`. No DOM, no network |
| `sync.js` | PeerJS transport: host/join, send/receive messages. Only file to replace for Firebase |
| `app.js` | Screens, rendering, wiring game + sync + localStorage |
| `game.test.js` | `node game.test.js` assert-based checks of `game.js` |

CDN libs (pinned versions): PeerJS, a QR code generator.

### State

Host holds full state: `{ code, players:[{id,name}], settings:{P,B},
owners:{ball→playerId|null}, pocketed:[ball…] (ordered, for undo) }`.

Each client gets a **public view**: players, counts left, pocketed balls with
revealed owners — plus **its own balls** only. Clients never receive the full
`owners` map.

### Messages (over PeerJS data connections)

- client → host: `join {name}`, `pocket {ball}`, `undo`
- host → client: `lobby {players}`, `state {publicView, myBalls}`

Host applies every action to its state and broadcasts fresh views.

### Persistence and reconnect

- Every device saves its latest state/view in `localStorage`, so reloading or
  reopening shows the game immediately.
- Host's PeerJS ID is derived from the room code, so after reopening the host
  re-registers the same ID and clients reconnect (retry loop) and receive a
  fresh state. Clients remember their player id to rejoin as the same player.
- While the host's tab is suspended (phone locked), pocket actions from others
  cannot be delivered; the UI shows "waiting for host".

### Secrecy limit

The host's device holds all assignments in memory/localStorage; its UI shows
only the host's own balls. Acceptable among friends.

## Testing

- `node game.test.js`: dealing (counts, no duplicates, neutrals), pocketing,
  undo, elimination, winner.
- Manual: `python3 -m http.server` → multiple browser tabs as players; phones on
  same Wi-Fi via the laptop IP.

## Future (not now)

- Swap `sync.js` for Firebase so the game continues while the host's phone is
  locked.
- Deploy to GitHub Pages.
