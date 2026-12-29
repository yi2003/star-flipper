import '@fontsource/bungee/latin-400.css';
import './ui/style.css';
import { Sound } from './audio.ts';
import { Game, type GameEvent } from './game.ts';
import { Input } from './input.ts';
import { Stage } from './render/stage.ts';
import { FIELD, MIDDLE, TARGETS } from './sim/layout.ts';
import { Machine, STEP } from './sim/machine.ts';
import { Pilot } from './sim/pilot.ts';
import { seeded } from './sim/random.ts';
import { load, save } from './storage.ts';
import { Hud } from './ui/hud.ts';

export interface DemoState {
  score: number;
  /** The ball being played, from 1. */
  ball: number;
  over: boolean;
  elapsed: number;
}

declare global {
  interface Window {
    __DEMO_STATE__?: DemoState;
  }
}

/** Steps one frame may catch up on before the game simply runs slow. */
const MAX_CATCH_UP = 6;
/** Hits heard per frame; the hardest win. */
const HITS_PER_FRAME = 4;
/** Seconds without a hand on the plunger until the knob starts to beckon. */
const IDLE = 2.2;
/** The demo always plays the same game, and rests this long before it starts over. */
const DEMO = { seed: 214, rest: 6 } as const;

async function start(root: HTMLElement): Promise<void> {
  // The case is printed with this face, so it has to be there first.
  await document.fonts.load('20px Bungee', 'STAR FLIPPER ’87').catch(() => []);

  const demo = new URLSearchParams(location.search).get('demo') === '1';
  root.classList.toggle('demo', demo);
  const fresh = (best: number) => new Game(new Machine(seeded(demo ? DEMO.seed : Date.now() >>> 0)), best);
  let game = fresh(demo ? 0 : load('best', 0));
  let pilot = demo ? new Pilot(seeded(DEMO.seed)) : undefined;
  const sound = new Sound(load('sound', 1) === 1);
  const canvas = root.querySelector<HTMLCanvasElement>('#view')!;
  const stage = new Stage(canvas);

  const nudge = () => game.nudge(game.machine.ball.x < MIDDLE ? 1 : -1);
  const mute = () => {
    sound.enabled = !sound.enabled;
    hud.setSound(sound.enabled);
    save('sound', Number(sound.enabled));
  };
  const hud = new Hud(root, { mute, nudge });
  hud.setSound(sound.enabled);
  const input = demo ? undefined : new Input(canvas, {
    handle: (x, y) => stage.handle(x, y),
    drawn: (from, to) => stage.drawn(from, to),
    shooting: () => game.machine.loaded,
    gesture: () => sound.unlock(),
    flip: (side, down) => game.press(side, down),
    restart: () => game.restart(),
    nudge, mute,
  });
  if (demo) addEventListener('pointerdown', () => sound.unlock());

  const resize = () => stage.resize(innerWidth, innerHeight);
  addEventListener('resize', resize);
  resize();
  document.addEventListener('visibilitychange', () => sound.pause(document.hidden));

  const pan = (x: number) => (x / FIELD.right) * 0.7;
  const react = (event: GameEvent) => {
    switch (event.type) {
      case 'launch':
        sound.snap(event.power, event.loaded);
        break;
      case 'gate':
        sound.gate();
        break;
      case 'flip':
        sound.flipper(event.up, event.side * 0.4);
        break;
      case 'target':
        sound.target(pan(TARGETS[event.id].x));
        break;
      case 'lane':
        sound.lane();
        break;
      case 'spin':
        sound.spin();
        break;
      case 'hole':
        sound.hole();
        break;
      case 'eject':
        sound.eject();
        break;
      case 'drain':
        sound.drain();
        break;
      case 'score':
        announce(event);
        break;
      case 'saved':
        stage.pops.show('SHOOT AGAIN', MIDDLE, -2.4, 1.4);
        break;
      case 'bonus':
        sound.bonus();
        stage.pops.show(`BONUS ${event.value}`, MIDDLE, -1.6, 1.5);
        break;
      case 'nudge':
        sound.thump();
        stage.shake(event.direction);
        break;
      case 'tilt':
        sound.tilt();
        stage.tilt();
        stage.pops.show('TILT', MIDDLE, -0.6, 1.8);
        break;
      case 'over':
        sound.over(event.record);
        stage.pops.show(event.record ? 'NEW BEST' : 'GAME OVER', MIDDLE, 0.4, 1.8);
        if (event.record) stage.flash();
        break;
    }
  };
  const announce = ({ value, x, y, label }: Extract<GameEvent, { type: 'score' }>) => {
    if (label === 'plain') {
      stage.pops.show(String(value), x, y, value >= 500 ? 0.9 : 0.6);
      return;
    }
    stage.pops.show(String(value), x, y, label === 'jackpot' ? 1.7 : 1.3);
    if (label === 'hole') return;
    if (label === 'jackpot') stage.pops.show('JACKPOT', MIDDLE, 0, 1.9);
    else stage.pops.show(label === 'bank' ? 'STAR LIT' : `BONUS X${game.multiplier}`, MIDDLE, -0.6, 1.4);
    sound.fanfare(label === 'jackpot');
    stage.flash();
  };
  const clatter = (hits: Extract<GameEvent, { type: 'hit' }>[]) => {
    hits.sort((a, b) => b.speed - a.speed);
    for (const { surface, id, speed, x } of hits.slice(0, HITS_PER_FRAME)) {
      if (surface === 'bumper' || surface === 'sling') {
        stage.kick(surface, id);
        if (surface === 'bumper') sound.bumper(id, pan(x));
        else sound.sling(pan(x));
      } else if (surface === 'wire' || surface === 'gate') sound.wire(speed, pan(x));
      else if (surface === 'post' || surface === 'flipper') sound.rubber(speed, pan(x));
      else if (surface !== 'arch' && surface !== 'target') sound.tap(speed, pan(x));
    }
  };

  let held = false;
  let idle = 0;
  let played = 0;
  let rested = 0;
  const advance = () => {
    if (pilot) {
      rested = game.over ? rested + STEP : 0;
      if (rested > DEMO.rest) {
        game = fresh(game.best);
        pilot = new Pilot(seeded(DEMO.seed));
      }
      if (!game.over) pilot.step(game);
    }
    if (input) {
      input.step();
      if (input.holding) game.machine.pull(input.amount);
      else if (held) {
        game.machine.pull(input.lost ? 0 : input.amount);
        game.machine.release();
      }
      held = input.holding;
      idle = held || !game.machine.loaded ? 0 : idle + STEP;
    }
    game.step();
    played += STEP;
  };

  let last = performance.now();
  let owed = 0;
  let savedBest = game.best;
  const frame = (time: number) => {
    requestAnimationFrame(frame);
    const elapsed = Math.max(0, (time - last) / 1000);
    last = time;
    owed = Math.min(owed + elapsed, MAX_CATCH_UP * STEP);
    // The small allowance keeps a steady 60 Hz clock from skipping a step to rounding.
    while (owed >= STEP - 1e-6) {
      owed -= STEP;
      advance();
      // Collected per step: a restarted demo has a new list.
      const hits = game.events.filter((event) => event.type === 'hit');
      clatter(hits);
      game.events.forEach(react);
      game.events = [];
    }

    const { machine } = game;
    const now = time / 1000;
    sound.spring(machine.plunger);
    sound.roll(machine.ball.rolling);
    hud.setPlaying(machine.ball.place === 'field' || machine.ball.place === 'hole');
    if (!demo && game.best !== savedBest) save('best', (savedBest = game.best));

    const blink = Math.floor(now * 4) % 2 === 0;
    stage.render(game, Math.max(0, owed / STEP), {
      reading: {
        score: game.score, best: game.best, ball: game.number, tilted: game.tilted, dark: blink && (game.tilted || (game.over && !demo)),
      },
      // Two short tugs, then a pause.
      beckon: idle > IDLE ? 0.16 * Math.max(0, Math.sin((idle - IDLE) * 7)) * Number((idle - IDLE) % 2.7 < 1.8) : 0,
    }, now, elapsed);

    if (demo) {
      window.__DEMO_STATE__ = {
        score: game.score,
        ball: game.number,
        over: game.over,
        elapsed: played,
      };
    }
  };
  requestAnimationFrame(frame);
}

const root = document.querySelector<HTMLElement>('#app')!;
start(root).catch((error: unknown) => {
  console.error(error);
  const message = document.createElement('p');
  message.className = 'failure';
  message.textContent = 'The game needs WebGL to run. Turn on hardware acceleration or try another browser.';
  root.append(message);
});
