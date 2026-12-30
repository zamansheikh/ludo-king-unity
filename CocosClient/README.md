# Royal Ludo (Cocos Creator)

The Royal Ludo client rebuilt in Cocos Creator 3.8.8 to keep the download small. It is a web page that
opens inside the Flutter app as a bottom sheet, with the same screens, art, sounds and rules as the Unity
version.

It uses the **same game server** as the Unity version ([`GameServer/`](../GameServer) in this repository),
without any change. Players on the
two versions can sit at the same table.

## Size

| | Size |
| --- | --- |
| Whole build | 6.1 MB |
| Downloaded before the lobby is ready | 3.7 MB, or about 2 MB when the server compresses text files |

Avatars, boards and themes are downloaded the first time they are shown.

## Build

1. Open this folder in Cocos Creator 3.8.8.
2. **Project → Build**, platform **Web Mobile**, then **Build**.

The result is in `build/web-mobile` (not stored in git). The page and its loading screen come from
`build-templates/`.

## Run it locally

Point the game server at the build. From the top folder of this repository:

```
cd GameServer
npm install
BUILD_DIR=../CocosClient/build/web-mobile npm start
```

In PowerShell, set the folder first with `$env:BUILD_DIR = "../CocosClient/build/web-mobile"`.

Open <http://localhost:5002/royal_ludo/>. For a second player on the same computer, open
<http://127.0.0.1:5002/royal_ludo/>: the browser treats it as another player.

The editor's own preview (`http://localhost:7456`) also works and uses the server on port 5002.

## Flutter

**Nothing changes in the app.** The page address, the session token, the `ZimoGameBridge` channel and its
messages are the same, so the `RoyalLudoSheet` widget in the
[main guide](../README.md#2-add-it-to-the-flutter-app) works as it is.

| Message | What the app should do |
| --- | --- |
| `{ "type": "close" }` | Close the sheet |
| `{ "type": "recharge" }` | Open the wallet / top-up screen |
| `{ "type": "share", "text": "...", "code": "..." }` | Open the phone's share sheet with `text` |

| Page address option | Meaning |
| --- | --- |
| `token` | The player's session token. Without it the player is a guest on that device. |
| `country` | Two-letter code for the Country leaderboard, for example `BD` |
| `api`, `ws` | Only needed when the page and the game server are on different hosts |

## Deploy

Follow the [deployment guide](../README.md#4-deploy-the-server) and
set `BUILD_DIR` to this build. Unlike the Unity build, these files are not compressed beforehand, so let the web
server do it. For nginx:

```nginx
gzip on;
gzip_proxied any;
gzip_types application/javascript application/json text/css font/ttf;
```

## Code

| Folder | What is in it |
| --- | --- |
| `assets/scripts/core` | Ludo rules and the computer players |
| `assets/scripts/net` | Game server connection, REST calls, Flutter messages |
| `assets/scripts/app` | Player profile, shop catalogue, sound, friends |
| `assets/scripts/game` | Board, pawns, dice and player plates |
| `assets/scripts/ui` | Drawing, text, animation and screen switching |
| `assets/scripts/screens` | Every screen and popup |
| `assets/resources` | Art (WebP), sounds and fonts, loaded when needed |
| `tests` | Compares the rules with the server's, move by move |

Useful address options while testing: `autoplay=1` plays your turns for you, `speed=4` speeds up games against
the computer.
