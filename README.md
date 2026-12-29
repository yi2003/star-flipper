# Star Flipper '87

A tabletop pinball machine in the browser: two flippers, three balls, bumpers, targets and a star hole.

![The table on a wooden desk, with the ball waiting on the plunger](screenshots/desktop.png)

TypeScript, Three.js and Web Audio. Every texture is drawn in code and every sound is synthesised;
the only bundled asset is the typeface Bungee.

```sh
npm install
npm run dev            # play at the printed address
npm run build          # type-check and bundle into dist/, ready for any static host
npm run preview        # serve dist/
npm test               # physics and rules
npm run check:browser  # headless smoke test, takes several minutes; rewrites screenshots/
```

`/?demo=1` plays by itself: always the same game, with a jackpot after about 15 seconds.

## Controls

| | Keyboard | Mouse or touch |
|---|---|---|
| Shoot: pull the plunger, let go | hold `Space` or `↓` | drag the yellow knob down |
| Left flipper | `A`, `←` or left `Shift` | press the left half |
| Right flipper | `D`, `→` or right `Shift` | press the right half |
| Nudge | `W` or `↑` | button at the top left (touch) |
| New game | `R` | shoot again after the last ball |
| Sound | `M` | button at the top right |

## Points

| | |
|---|---|
| Bumper | 100 |
| Slingshot | 50 |
| Spinner | 100 per half turn |
| Target | 500, or 3000 for the last one of a bank |
| Star hole | 2000, or 10 000 when a bank of three targets has lit it |
| Top lane | 500, or 2000 for the third one, which also raises the bonus multiplier, up to 5X |
| Lanes beside the flippers | 200 inside, 1000 outside |

- How far you pull the plunger decides which top lane the ball drops into.
- The bonus grows with the play and is paid, times the multiplier, when the ball is lost.
- A ball lost in its first 10 seconds comes back once, while SHOOT AGAIN is lit.
- The flippers move the lit top lanes from side to side.
- The fourth quick nudge tilts the table: no flippers, points or bonus until the next ball.
- The best score is kept in the browser.

## How it works

- `src/sim/physics.ts` is a small 2D solver with continuous collision detection, also against the moving flippers.
- `src/sim/layout.ts` places everything on the table, for both the solver and the renderer.
- `src/sim/machine.ts` is the mechanism; `src/game.ts` adds points, balls and tilt; `src/sim/pilot.ts` plays the demo.
- `src/render/`, `src/audio.ts` and `src/ui/` only read the game.
