# Open items

Things that need a decision, an account, or a second device. Everything else in
the Figma file (pages 01–13) is built in Unity as editable prefabs under
`Assets/_Project/Resources/Prefabs` (re-bake with **Royal Ludo ▸ Bake UI Prefabs**).

## Needs your decision

- **Prize economics.** Figma shows "Win: 7,600" for a 2,000 table. The game pays
  first place 1.8× / 2.0× / 2.6× the fee (2 / 3 / 4 players). Change
  `OnlineSetupScreen.FirstPrize` and `GameServer/src/lobby.js` together if you want
  different numbers.
- **Shop prices.** They follow Figma where it shows a price (Ruby 90 gems, Sapphire 500 coins, Night theme
  90 gems, and so on). Items Figma shows as "Owned" have our own price: Golden dice 4,000, Gem pawns 2,500,
  Fort board 5,000 and Desert theme 5,000 coins. Galaxy dice and Elephant pawns unlock at level 10. New
  players start with 50 gems. All of it is in `Catalog.cs`.
- **Bundles.** Figma names the bundles and their prices but not the exact items; the choice is in `Catalog.Bundles`.
- **Special event.** "Win 5 online games this week" for the Golden Dice (2,000 coins
  if already owned). Resets every Monday UTC. Adjust in `Profile.EventGoal`.
- **Achievements.** Six badges with coin rewards (500–5,000). Goals are in
  `AchievementsScreen.Badges`.
- **Welcome text.** Figma says "Here's 1,000 coins to start"; the popup shows the
  real starting balance (5,000).

## Needs a backend / service

- **Country leaderboard.** Works once the app adds `&country=XX` to the game's address (README, section 5).
- **Player reports** are saved to a file on the server; reading them and acting on them is up to you.
- **Push notifications.** Room invites reach friends who have the game open, not a closed app.
- **Wallet.** Coins, gems and shop items aren't connected to the app's wallet yet
  (README, section 6).
- **Tournament** card is shown as "Coming soon".
- **Translations.** Language choice is saved; text stays English.
- **Server deploy.** Deploy the game server together with the new WebGL build: friends, invites, levels and
  the leaderboard tabs need both.

## Art / rendering limits

- Legacy uGUI Text can't draw colour emoji, so emoji in Figma copy are replaced by
  the PNG emote/icon art.
- The moonlit and desert board part sets weren't exported; those boards use their
  full-board PNGs.
- Identical repeated Figma nodes (track cells, room-code digits) were imported once
  and reused.
- The Lilita font has no ≡ or ⌄ glyphs; the menu icon is drawn as three bars and the
  dropdown chevron is a rotated ‹.
- The results laurels (Figma 8.1) are vector art and weren't exported.
- `FrameStyle.ModeRed` colours were sampled from the exported card art.

## Testing still to do

- Online play between two real phones (so far tested with browsers and automated players).
- Load test, to know how many players one server can take.
- Play a full Local (pass-the-phone) game with 3–4 humans.
- Check inside the Flutter bottom sheet on a real phone (the README sample code hasn't been compiled).
