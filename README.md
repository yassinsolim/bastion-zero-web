# BASTION ZERO: ORBITAL DEFENSE

Tower defense in the browser where the turrets are the maze. Every one you place reroutes the enemy, live.

**[Play it](https://yassinsolim.github.io/bastion-zero-web/)**

![A walled-off canyon with the next wall refused](docs/blocked.jpg)

## The game

Hold the reactor core for 20 waves, then go on in endless mode if you like. Enemies take the shortest way from portal to core, so a longer maze means more time under fire. Hover over a tile to see the new route before you pay for it. A turret that would close the last way through, or trap an enemy already on the board, is refused.

| Key | Turret | Good at |
| --- | --- | --- |
| 1 | Pulse Autocannon | Cheap walls that shoot |
| 2 | Tesla Arc Spire | Jumps across 3 to 5 enemies and strips shields |
| 3 | Thermal Laser Prism | Burns up to 3× hotter the longer it holds one target |
| 4 | Cryo Frost Emitter | Slows everything near it by 35% to 55% |
| 5 | Plasma Mortar | Shells arc over walls and hit whole groups |
| 6 | HV Railgun | Goes through a whole line, straight past armor |

Mortars and railguns hit chilled enemies 25% harder. Each turret has three tiers and sells for 75% of what you spent on it. Save the Ion Strike for the Juggernauts that come every fifth wave.

| Map | What it is like |
| --- | --- |
| Open Canyon | One portal and a wide open floor |
| Twin-Portal Citadel | Two portals, with the core between them |
| Magma Bridge | Four bridges over lava, and ledges that add 20% range |

![Twin-Portal Citadel](docs/citadel.jpg)
![Magma Bridge](docs/magma.jpg)

## Controls

| | |
| --- | --- |
| Pick and place a turret | 1 to 6, then click |
| Orbital Ion Strike | Q, then click |
| Upgrade, sell, change target of the selected turret | U, X, T |
| Send the next wave early for bonus credits | N |
| Pause, change speed | Space, F |
| Turn, zoom, move the view | Right-drag, wheel, WASD or arrows |
| Reset the view, mute | R, M |
| Cancel | Esc or right-click |

On a touch screen, tap a tile once to preview and again to build. Drag to move and pinch to zoom.

## How it works

- **Pathing** (`src/pathing`): one flow field spreads from the core over the grid and gives every enemy its next step. Before a turret is placed, an A* search checks that each portal still has a way through, and a trial flow field checks every enemy on the board.
- **Simulation** (`src/sim`, `src/turrets`, `src/enemies`): 60 fixed steps a second, separate from drawing, so 3× speed plays by the same rules.
- **Graphics** (`src/render`): Three.js on WebGL2. Turrets and enemies are built in code and drawn as instances. If frames run long, the game lowers its resolution.
- **Sound** (`src/audio`): everything is synthesised with Web Audio.

There are no model, texture or audio files. The only asset is the [Barlow](https://github.com/jpt/barlow) typeface (SIL Open Font License).

## Development

```sh
npm install
npm run dev
npm test          # rules, pathing and whole simulated campaigns
npm run build
npm run e2e       # plays dist/ in Chromium
```

`npx playwright install chromium` fetches the browser for the last one. Set `GPU=1` to use the graphics card, check the frame rate and play a whole campaign. Set `URL` to test a deployed copy.
