# Royal Ludo: technical reference

Start with the [README](../README.md) for the Flutter guide, deployment and go-live checklist.

Royal Ludo ships as a Unity **WebGL** build that the Flutter app opens in a
WebView inside a bottom sheet covering about 60% of the screen. The layout matches
the Greedy (ferris-wheel) game, so the same host code works for both.

```
Flutter app
 └─ bottom sheet (60% height)
     └─ WebView → https://<host>/royal_ludo/?token=…&api=…&ws=…
         └─ Unity WebGL (transparent canvas, bottom-anchored 1080×1440 stage)
             ├─ REST  → {api}/ludo/*, {api}/games/session/extend
             └─ WS    → {ws}  realtime matches
```

## Project layout

| Path | What |
| --- | --- |
| `Assets/_Project/Scripts/Core` | Pure C# rules engine (`LudoGame`) and bot AI (`BotBrain`). No Unity references. |
| `Assets/_Project/Scripts/Runtime` | Unity client: `App` (bootstrap, profile, catalog), `Net` (bridge, socket, online client), `UI`, `Game`, `Audio`. |
| `Assets/_Project/Tests/EditMode` | Rules engine tests (Test Runner → EditMode). |
| `Assets/_Project/Plugins/WebGL` | `ZimoBridge.jslib` (host messages) and `LudoSocket.jslib` (browser WebSocket). |
| `Assets/_Project/Resources/Art` | Art exported from the Figma file, by category. |
| `Assets/WebGLTemplates/RoyalLudo` | Transparent, bottom-anchored WebGL page with the branded loader. |
| `Assets/_Project/Editor/ProjectSetup.cs` | `Royal Ludo` menu: configure imports, scene, player settings, build. |
| `GameServer/` | Node.js authoritative match server (Express + ws). |

## Building

In the editor: **Royal Ludo → Build WebGL**. From the command line:

```
Unity.exe -batchmode -quit -projectPath . -buildTarget WebGL -executeMethod RoyalLudo.EditorTools.ProjectSetup.BuildWebGL -logFile Logs/build.log
```

The output goes to `Builds/WebGL`. The server serves it at `/royal_ludo/`.

```
cd GameServer
npm install
npm start            # http://localhost:5002/royal_ludo/
npm test             # rules, match, rejoin, leaderboard, friends and online tests
```

Environment variables are listed in the [README](../README.md#4-deploy-the-server).

## URL parameters

| Param | Meaning | Default |
| --- | --- | --- |
| `token` | Session token from the app. Identifies the player to the server. | none (the game plays as a guest identified by device id) |
| `api` | REST base URL. | `<page origin>/api/v1` |
| `ws` | WebSocket URL. | `ws(s)://<page origin>/ws` |
| `host` | Any value marks the game as embedded even without a token. | none |
| `country` | The player's two-letter country code, for the Country leaderboard. | none |

The token is refreshed every 10 minutes with `POST {api}/games/session/extend`
(`Authorization: Bearer <token>`); `data.token` (or a top-level `token`) in the response replaces it.
The player id is taken from the token's user id claim, so it stays the same when the token changes.

## Messages to the host

The game calls `window.ZimoGameBridge.postMessage(json)` when the host injects that
object, and falls back to `window.parent.postMessage(json, "*")`. Flutter
should register a JavaScript channel named `ZimoGameBridge` (the same channel the Greedy game uses).

| `type` | Extra fields | Host should |
| --- | --- | --- |
| `close` | | Dismiss the bottom sheet. |
| `recharge` | | Open the wallet / gem top-up screen. |
| `share` | `text`, `code` | Open the native share sheet with `text`. |

Clipboard copy and vibration are handled inside the page (`navigator.clipboard`,
`navigator.vibrate`).

## Realtime protocol

JSON over one WebSocket. Every message has a `t` field.

**Client → server:** `hello` (token or device id, name, avatar, frame, level, country, coins; may be sent again to update them), `queue`
(`variant`: classic | quick | team, `players`, `fee`), `cancel`, `createRoom`, `joinRoom`
(`code`), `startRoom`, `leaveRoom`, `roll`, `move` (`pawn`), `emote` (`id`), `leave`, `back`
(take the seat back from a bot), `ping`. Friends: `friends` (ask for the list), `searchPlayers` (`text`),
`addFriend`, `removeFriend`, `inviteFriend` and `report` (each with the player's `id`).

**Server → client:** `welcome` (`inMatch` when a match is still running), `queued`, `cancelled`, `room`, `matchStart` (seats, your
colour, fee, pot, winner's `prize`, `room` for friends rooms, `resumed` when rejoining, full state), `turn`, `rolled`, `moved`
(path, captures), `missed`, `seat` (a seat handed to a bot or back), `left`, `emote`,
`gameOver` (ranking, rewards, balance), `error` (`bad_token` when the session is not valid), `pong`. Friends: `friends` and
`found` (people with `status` online, playing, offline, request, sent or suggested), `friendRequest`, `requestSent`,
`friendAdded`, `invite` (`code`, `name`), `inviteSent`, `reported`.

The client stays connected in the lobby so that friends see the player online and invites arrive.

The server is authoritative: it rolls the dice, validates moves, runs a 15 s turn
timer, and hands a seat to a bot after three missed turns until the player sends `back`,
`roll` or `move`. A match nobody is playing ends after 60 s (`ABANDON_MS`). Clients replay the
server's `rolled` and `moved` events through the same `LudoGame` engine, so the
board always matches the server. Reconnecting with the same token or device id resumes the
match from the `matchStart` snapshot.

Entry fees are limited to 0, 100, 250, 500, 1000, 2000, 2500, 5000 and 10000. Prize multipliers of
the entry fee: 2 players 1.8× to the winner; 3 players 2.0× / 0.7×; 4 players 2.6× / 0.9×;
Team 1.8× to each winner. Players who quit get no prize and rank below everyone who stayed;
the first to quit is last. In Team, a bot plays on for the partner; when both have quit, the other
team wins.

## Wallet: before production

The bundled server keeps its own balances (saved with the rankings in `DATA_FILE`), and for guests (no token) it
trusts the coin balance the client reports in `hello`. That is fine for
development but not for real money or real coins. For production, replace the balance
methods (`get`, `adjust`) in `GameServer/src/wallet.js` with calls to the app backend:

1. On `hello`, look up the player's balance by token.
2. On `matchStart`, debit the entry fee through the backend.
3. On `gameOver`, credit the prizes through the backend.

Then make the client read coins from the server (the `welcome` and `gameOver` messages already
carry `coins`) instead of its local `PlayerPrefs` profile.
