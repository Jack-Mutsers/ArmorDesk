# ArmorDesk

Finds the best Destiny 2 Tier 5 armor (Armor 3.0) for the stats and set bonuses you want, checks what you already own, and equips it. It does the same for Destiny 1; choose the game at the top left.

1. **Ideal set**: the best build for your targets, per armor slot. It uses pieces you own where they fit and shows what is left to farm.
2. **Best from my armor**: the closest you can get with the Tier 5 pieces you have now.
3. **Equip**: moves and wears the armor, then sets the stat mods, tuning, other mods, aspects and fragments. It shows every step before it starts. Your character must be in orbit, in a social space or out of the game.

**Open in DIM** opens the build as an unsaved loadout in Destiny Item Manager, where you can save or share it.

Calculating works offline; the pictures of armor and set bonuses are loaded from Bungie. Steps 2 and 3 need a Bungie account.

## Installing
Download `ArmorDesk-Setup-<version>.exe` from the [newest release](https://github.com/Jack-Mutsers/ArmorDesk/releases/latest) and run it. Windows may warn about an unknown publisher, because the installer isn't signed: choose More info, then Run anyway.

ArmorDesk looks for a new release when it starts and every six hours after that, or after 15 minutes when GitHub couldn't be reached. It shows the new version, and installs it when you choose Update now. Your version is in the title bar and at the bottom of the left side.

## Signing in
Choose Sign in with Bungie. That opens Bungie's page in your browser; after you approve ArmorDesk, Bungie opens `armordesk://signin`, which the installer has connected to ArmorDesk. Your sign-in is stored in `%LOCALAPPDATA%\ArmorDesk\account.bin`, encrypted for your Windows user, and only sent to Bungie.

A version you build yourself has no Bungie app built in. Choose Connect Bungie account there and register your own at https://www.bungie.net/en/Application:
- OAuth Client Type: Confidential
- Redirect URL: `armordesk://signin`
- Scope: read your Destiny 2 vault and inventory, and move or equip gear

## Destiny 1
Uses the same sign-in, when a PlayStation or Xbox account with Destiny 1 characters is linked to your Bungie account. With both, you choose one next to Refresh.

You choose a tier from 0 to 5 for Intellect, Discipline and Strength, and an exotic if you want. ArmorDesk shows the best set from your characters and vault, every combination of tiers your armor can reach, and the set with the fewest new pieces to find. Equip moves the armor and puts it on. Bungie offers no way to switch the stat nodes on armor, so you get a list of those to set in the game.

- Each tier is 60 points, and a stat stops counting at 300. All seven slots count: helmet, gauntlets, chest, legs, class item, artifact and ghost.
- A piece has two stat nodes, of which one can be on. In the vault Bungie doesn't say whether a node is unlocked.
- One exotic across helmet, gauntlets, chest and legs. Exotic class items don't count towards it.
- Armor below 280 light is left out, and so is the artifact Memory of Felwinter, which takes your super away.
- Stats grow until 335 light. "Count armor as fully infused" shows what a piece will have by then.
- The size of a perfect roll, the stat nodes and the growth by light follow Destiny Item Manager's Destiny 1 code (MIT licence).

## Destiny 2 rules it uses
- Tier 5 pieces: 30 / 25 / 20, in one of the 12 archetypes. The archetype fixes the first two stats, the third can be any other stat.
- Masterwork: +5 in the three remaining stats.
- Tuning mod: +5 in the piece's tuned stat and −5 in any other, or Balanced Tuning (+1 in the three lowest stats).
- One +10 stat mod per piece. Stats stop at 200.
- Exotics can use every tuning mod. Exotic class items count only when you own them, with their own rolls.
- Set bonuses: one set with 2 or 4 pieces, or two sets with 2 each. Exotics don't count.
- Sources of sets: raids, dungeons, PvP (Trials of Osiris, Crucible, Competitive, Iron Banner), and PvE for everything else. Bungie names most of them; `scripts/build-data.mjs` lists the others by hand and prints `NO SOURCE` for a new set it doesn't know. `node tests/sources.mjs` checks them.
- An aspect or fragment is marked Required only when it is proven that the targets can't be met without it. The notice names one way to free it; lowering another stat can work too.
- Fragment changes per subclass and class. Echo of Persistence and Spark of Focus lower Weapons on Hunter, Health on Titan and Class on Warlock.

## Working on it
- `web/d1/` is the Destiny 1 side. `node scripts/build-data-d1.mjs` refreshes `web/d1/data.js`; `node tests/d1.mjs` compares it with a full search and equips sets on a simulated account.
- `node scripts/build-data.mjs` refreshes `web/data.js` and `web/data-account.js` from Bungie's game database after a game update.
- `node scripts/serve.mjs` serves the interface on http://localhost:5177 with a simulated Bungie account (`tests/fake-bungie.mjs`).
- `node tests/brute.mjs <0-3>` compares the solver with a full search; `node tests/builds.mjs <0-3>` recounts full builds; `tests/owned.mjs` checks owned armor, sets and exotics; `tests/equip.mjs` equips builds on the simulated account; `tests/app.mjs` tests the published app. The shards can run at the same time.
- `build-installer.ps1 -Version 1.8.0-local` makes `dist\ArmorDesk-Setup-1.8.0-local.exe`. Test versions don't look for updates.
- `node tests/update.mjs` installs a separate test copy, lets it update itself from a simulated release and removes it again.

## Releases
Work on `develop` and open a pull request into `main`. Everything is tested, built and published by GitDesk on this PC (`.gitdesk/pipeline.json`), without GitHub Actions:
- Run checks locally, on a pull request, runs the tests and builds a test installer.
- Release from this PC, after a merge into `main`, tests, builds and publishes the next version. Raise `versionPrefix` for a new minor or major version.

A release needs `ArmorDesk_API_Key.secret.txt` in the project folder, with the Bungie app everyone signs in through: the lines `API Key`, `OAuth client_id` and `OAuth client_secret`, each with its value on the next line. Git ignores that file. The keys identify the app, not a person, and anyone can extract them from the installer. If they are misused, make new ones on Bungie's application page, change the file and release again.

The solver is [HiGHS](https://highs.dev) (MIT licence, see `web/vendor/HIGHS-LICENSE.txt`).
