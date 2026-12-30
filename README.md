# Royal Ludo

An online Ludo game for 2, 3 or 4 players (Classic, Quick and 2v2 Team), made to open
inside a Flutter app as a bottom sheet.

It has two parts, a game page and a game server, and both must come from the same version of this repository.
The game page comes in two versions with the same screens, rules and Flutter messages. **Pick one:** they use the
same server and page address, and players on either one meet at the same tables.

| Part | What it is | Where |
| --- | --- | --- |
| **Game, Unity version** | Unity WebGL build (web page) | `Builds/WebGL` (built, not stored in git) |
| **Game, small version** | The same game made in Cocos Creator: 6.1 MB in total, about 2 MB before the lobby opens | `CocosClient/` ([its guide](CocosClient/README.md)) |
| **Game server** | Node.js server: matchmaking, rooms, dice, bots, leaderboard. It also serves the game page. | `GameServer/` |

```
Flutter app ── bottom sheet ── WebView ── https://games.example.com/royal_ludo/?token=…
                                             ├─ wss://games.example.com/ws        live matches
                                             └─ https://games.example.com/api/v1  leaderboard, session
```

**Contents:** [1. Try it locally](#1-try-it-locally) · [2. Add it to Flutter](#2-add-it-to-the-flutter-app) ·
[3. Session token](#3-session-token) · [4. Deploy](#4-deploy-the-server) · [5. Leaderboard](#5-leaderboard) ·
[6. Coins and gems](#6-coins-and-gems) · [7. Go-live checklist](#7-go-live-checklist) · [8. Troubleshooting](#8-troubleshooting)

---

## 1. Try it locally

You need [Node.js](https://nodejs.org) 18 or newer, and the game build in `Builds/WebGL`.

```
cd GameServer
npm install
npm start
```

Open <http://localhost:5002/royal_ludo/>.

**To play against yourself,** open the game at `http://localhost:5002/royal_ludo/` in one window and
`http://127.0.0.1:5002/royal_ludo/` in another. The browser treats the two addresses as two different
players. For three or four players, add private windows, other browsers, or phones on the same Wi-Fi
(`http://<your computer's IP>:5002/royal_ludo/`).

Then pick **Play Online** with the same mode, player count and entry fee in each window, or **Friends →
Create Room** and join with the code. Seats still empty after 8 seconds of matchmaking are filled by bots.

## 2. Add it to the Flutter app

The game is a web page, so there is no Unity plugin to install.

**`pubspec.yaml`** (these versions need Flutter 3.38 or newer)

```yaml
dependencies:
  webview_flutter: ^4.14.1
  share_plus: ^13.3.1
```

**`royal_ludo_sheet.dart`**

```dart
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Opens Royal Ludo in a bottom sheet.
///
/// [token] is a fresh session token from your backend (see "Session token").
/// [onRecharge] opens your wallet / top-up screen.
Future<void> showRoyalLudo(
  BuildContext context, {
  required String token,
  required VoidCallback onRecharge,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,             // allows the sheet to be taller than half the screen
    enableDrag: false,                    // drags belong to the game
    backgroundColor: Colors.transparent,  // the game draws its own rounded panel
    builder: (_) => RoyalLudoSheet(token: token, onRecharge: onRecharge),
  );
}

class RoyalLudoSheet extends StatefulWidget {
  const RoyalLudoSheet({super.key, required this.token, required this.onRecharge});

  final String token;
  final VoidCallback onRecharge;

  @override
  State<RoyalLudoSheet> createState() => _RoyalLudoSheetState();
}

class _RoyalLudoSheetState extends State<RoyalLudoSheet> {
  // Change this to your server.
  static final Uri _game = Uri.parse('https://games.example.com/royal_ludo/');

  late final WebViewController _controller;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.transparent)
      // The name must be exactly "ZimoGameBridge": the game looks for it.
      ..addJavaScriptChannel('ZimoGameBridge', onMessageReceived: _onGameMessage)
      ..setNavigationDelegate(NavigationDelegate(
        // The token is on the page address, so never let the page leave your server.
        onNavigationRequest: (request) => Uri.parse(request.url).host == _game.host
            ? NavigationDecision.navigate
            : NavigationDecision.prevent,
      ))
      ..loadRequest(_game.replace(queryParameters: {'token': widget.token}));
  }

  void _onGameMessage(JavaScriptMessage message) {
    if (!mounted) return;
    final data = jsonDecode(message.message) as Map<String, dynamic>;
    switch (data['type']) {
      case 'close':
        Navigator.of(context).pop();
      case 'recharge':
        widget.onRecharge();
      case 'share':
        SharePlus.instance.share(ShareParams(text: data['text'] as String));
    }
  }

  @override
  Widget build(BuildContext context) {
    // The game is 3:4 (1080 x 1440), about 60% of a normal phone screen.
    final screen = MediaQuery.sizeOf(context);
    final height = math.min(screen.width * 4 / 3, screen.height * 0.9);
    return SizedBox(
      height: height,
      width: double.infinity,
      child: WebViewWidget(controller: _controller),
    );
  }
}
```

**Open it from any button**

```dart
final token = await myBackend.createGameToken();
if (!context.mounted) return;
await showRoyalLudo(
  context,
  token: token,
  onRecharge: () => Navigator.of(context).pushNamed('/wallet'),
);
```

**Android:** make sure `android/app/src/main/AndroidManifest.xml` has
`<uses-permission android:name="android.permission.INTERNET"/>`. **iOS:** nothing to add when the server
uses `https`.

**Testing against a server on your own computer:** use `http://10.0.2.2:5002/royal_ludo/` on the Android
emulator, `http://localhost:5002/royal_ludo/` on the iOS simulator, and the computer's IP on a real phone.
Plain `http` is blocked by default, so for debug builds only, set `android:usesCleartextTraffic="true"` on
Android or `NSAllowsLocalNetworking` on iOS.

### Messages from the game

The game sends JSON text through the `ZimoGameBridge` channel. Ignore any `type` you don't know.

| `type` | Also contains | What the app should do |
| --- | --- | --- |
| `close` | | Close the sheet. |
| `recharge` | | Open the wallet / top-up screen. |
| `share` | `text`, `code` | Open the phone's share sheet with `text`. `code` is empty when there is no room yet. |

### Page address options

| Parameter | Meaning | If left out |
| --- | --- | --- |
| `token` | The player's session token | The player is a guest, remembered only on that device |
| `api` | REST address, e.g. `https://games.example.com/api/v1` | `/api/v1` on the page's own server |
| `ws` | Live match address, e.g. `wss://games.example.com/ws` | `/ws` on the page's own server |

When the server in this repository serves the page, `token` is the only one you need.

## 3. Session token

The token tells the game server **who the player is**. It must be a JWT signed by your backend:

| Claim | Needed | Meaning |
| --- | --- | --- |
| `sub` (or `userId`, `user_id`, `id`) | Yes | Your user id. It must never change for a user: wins and rejoining depend on it. |
| `exp` | Recommended | Expiry time. About 15 minutes is a good length. |

Give the game server the matching key, or **anyone could pretend to be another player**:

- `JWT_SECRET` for HS256 tokens, or
- `JWT_PUBLIC_KEY` (PEM text) for RS256 tokens.

**Keeping the session alive.** Every 10 minutes the game calls:

```
POST {api}/games/session/extend
Authorization: Bearer <current token>

→ 200 { "data": { "token": "<new token>" } }
```

Your backend has to answer this, because only it can sign a new token. The game server's own version just
hands the same token back, which is enough for development only. If a player reconnects with an expired
token, the game shows "Session expired" and asks them to reopen it.

## 4. Deploy the server

One machine or container with Node 18+ is enough. Copy `GameServer/` and `Builds/WebGL/` to it, keeping the
same folder layout (or set `BUILD_DIR`). For the small version, copy `CocosClient/build/web-mobile` instead and point
`BUILD_DIR` at it. Then:

```
cd GameServer
npm ci --omit=dev
JWT_SECRET=... DATA_FILE=/var/lib/royal-ludo/players.json npm start
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5002` | Port to listen on |
| `JWT_SECRET` / `JWT_PUBLIC_KEY` | none | Key used to check tokens. **Set one in production.** |
| `JWT_ID_CLAIM` | `sub`, `userId`, `user_id`, `id` | Claim that holds the user id, if yours has another name |
| `DATA_FILE` | `GameServer/data/players.json` | Where wins and rankings are saved. Put it on a disk that survives a redeploy, and back it up. |
| `BUILD_DIR` | `Builds/WebGL` | Folder of the game build |
| `QUEUE_FILL_MS` | `8000` | Wait before bots fill empty seats |
| `ABANDON_MS` | `60000` | How long a match runs with nobody playing |

Put it behind HTTPS. The app needs `https` and `wss`. Example for nginx:

```nginx
# Session renewal goes to YOUR backend, which signs the new token.
location = /api/v1/games/session/extend {
    proxy_pass https://your-app-backend.example.com;
    proxy_ssl_server_name on;
}

# Everything else goes to the game server.
location / {
    proxy_pass http://127.0.0.1:5002;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
}
```

- Run **one** server process. Matches live in its memory, so two copies would not see each other's players.
- A restart ends the matches being played. Check that `matches` is `0` at `/api/v1/ludo/health` first.
- Update the game and the server together.

## 5. Leaderboard

Players are ranked by **online wins** (matchmaking and friends rooms): first place, or both partners of the
winning team. Ties go to whoever needed fewer games. Games against the computer and pass-the-phone games
don't count. An online match whose empty seats were filled by bots does.

```
GET /api/v1/ludo/leaderboard?period=daily|weekly|all&scope=global|friends|country
Authorization: Bearer <token>        (optional: marks the player's own row)

{
  "period": "weekly",
  "scope": "global",
  "entries": [ { "rank": 1, "name": "Meera", "avatar": 7, "wins": 12, "coins": 8400, "you": false } ],
  "me":      { "rank": 23, "name": "Kabir", "avatar": 3, "wins": 2, "coins": 5100, "you": true }
}
```

`entries` holds the top 50. `me` is `null` until the player has a win in that period. Days start at 00:00 UTC
and weeks on Monday.

The **Friends** tab ranks the player with the friends they added in the game. The **Country** tab needs the
player's country from your app: add it to the game's address as a two-letter code, for example `&country=BD`.
Without it that tab stays empty.

### Friends and reports

Players add each other by name or after playing together, and invite friends who have the game open into a room.
An invite arrives in the game's bell list; the game doesn't send phone notifications. Friends are saved in
`DATA_FILE` with the rankings.

When a player reports somebody at their table, the server adds a line to `reports.jsonl` next to `DATA_FILE`
(who, about whom, when, which match). Nothing happens automatically: someone on your side has to read it.

## 6. Coins and gems

**This part needs your backend before real coins or money are involved.** The game server keeps its own coin
balance so the game can be played and tested: new players start with 5,000 coins, entry fees are taken when a
match starts, and prizes are paid when it ends. It is not connected to your app's wallet:

- Buying coins or gems in your app does not change the balance in the game.
- Shop items, gems and daily rewards are stored on the player's device.

To connect it, replace `get` and `adjust` in `GameServer/src/wallet.js` with calls to your wallet service.
[docs/INTEGRATION.md](docs/INTEGRATION.md) lists the points where fees are taken and prizes are paid.

## 7. Go-live checklist

- [ ] The server is on HTTPS, and the game opens at `https://<your host>/royal_ludo/`
- [ ] `JWT_SECRET` or `JWT_PUBLIC_KEY` is set (the start-up warning "Session tokens are NOT verified" is gone)
- [ ] `/api/v1/games/session/extend` is answered by your backend
- [ ] `DATA_FILE` is on permanent, backed-up storage
- [ ] The wallet is connected (section 6)
- [ ] Tested in the real app on one Android phone and one iPhone: open, close, share, recharge
- [ ] Two phones played a full match, and the winner appeared on the leaderboard
- [ ] A phone that lost its connection in a match came back to the same table

## 8. Troubleshooting

| Problem | Likely cause |
| --- | --- |
| Blank sheet or endless loading | The game build is missing on the server or `BUILD_DIR` is wrong, or plain `http` is blocked (section 2) |
| The game opens but can't go online | The proxy doesn't pass WebSocket upgrades (section 4), or `ws` is wrong |
| "Session expired" straight away | The key doesn't match the one that signed the token, or the token has expired |
| "Session expired" after a while | `/games/session/extend` doesn't return a new token |
| Close, share or recharge do nothing | The channel isn't named exactly `ZimoGameBridge` |
| "Can't load the rankings" | `api` points to a server without `/ludo/leaderboard` |
| Rankings empty after a redeploy | `DATA_FILE` was on a temporary disk |

## For developers

- **Build the game:** open the project in Unity 6000.3.24f1 and choose **Royal Ludo → Build WebGL**.
- **Build the small version:** open `CocosClient` in Cocos Creator 3.8.8, see [its guide](CocosClient/README.md#build).
- **Server tests:** `npm test` in `GameServer`. **Rules tests:** Unity Test Runner → EditMode.
- **Project layout and live-match protocol:** [docs/INTEGRATION.md](docs/INTEGRATION.md)
- **Known gaps:** [docs/OPEN_ITEMS.md](docs/OPEN_ITEMS.md)
