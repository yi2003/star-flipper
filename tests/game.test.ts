import { describe, expect, it } from 'vitest';
import { BALLS, Game, POINTS, SAVER_SECONDS } from '../src/game.ts';
import { APRON_Y, BANK, HOLE, MIDDLE, TARGETS, TOP_LANES } from '../src/sim/layout.ts';
import { Machine, STEP } from '../src/sim/machine.ts';
import { Pilot } from '../src/sim/pilot.ts';
import { seeded } from '../src/sim/random.ts';

const run = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds; t += STEP) game.step();
};
/** A game with the first ball in play and the saver spent. */
const playing = (best = 0) => {
  const game = new Game(new Machine(seeded(5)), best);
  start(game);
  return game;
};
const start = (game: Game) => {
  run(game, 1);
  game.machine.pull(0.9);
  game.machine.release();
  while (game.machine.ball.place !== 'field') game.step();
  game.step();
  game.saver = 0;
};
const put = (game: Game, x: number, y: number, vx = 0, vy = 0) => Object.assign(game.machine.ball, { place: 'field', x, y, vx, vy, still: 0 });
const lose = (game: Game) => {
  put(game, MIDDLE, APRON_Y - 0.1, 0, -8);
  game.step();
};
const hitBank = (game: Game, side: 0 | 1) => {
  for (let i = side * BANK; i < (side + 1) * BANK; i++) {
    put(game, TARGETS[i].x - TARGETS[i].side * 0.3, TARGETS[i].y, TARGETS[i].side * 8, 0);
    game.step();
    game.step();
  }
};

describe('scoring', () => {
  it('pays for targets, and a full bank lights the star for the jackpot', () => {
    const game = playing();
    const before = game.score;
    hitBank(game, 1);
    expect(game.score - before).toBe((BANK - 1) * POINTS.target + POINTS.bank);
    expect(game.lit).toBe(true);
    put(game, HOLE.x, HOLE.y);
    game.step();
    expect(game.score - before).toBe((BANK - 1) * POINTS.target + POINTS.bank + POINTS.jackpot);
    expect(game.lit).toBe(false);
    run(game, 0.8);
    expect(game.machine.table.targets.some(({ off }) => off)).toBe(false);
  });

  it('raises the multiplier for three lanes, and the flippers move the lit ones', () => {
    const game = playing();
    game.lanes.fill(false);
    const roll = (i: number) => {
      put(game, TOP_LANES[i].x, TOP_LANES[i].y + 0.03, 0, -4);
      game.step();
    };
    roll(0);
    expect(game.lanes).toEqual([true, false, false]);
    game.press(1, true);
    expect(game.lanes).toEqual([false, true, false]);
    game.press(0, true);
    expect(game.lanes).toEqual([true, false, false]);
    roll(1);
    roll(2);
    expect(game.multiplier).toBe(2);
    expect(game.lanes).toEqual([false, false, false]);
  });

  it('pays the bonus times the multiplier when the ball is lost', () => {
    const game = playing();
    game.bonus = 1200;
    game.multiplier = 3;
    const before = game.score;
    lose(game);
    expect(game.score - before).toBe(3600);
  });
});

describe('a game', () => {
  it('has three balls, keeps the best score and starts again with the next shot', () => {
    const game = playing(100);
    for (let ball = 1; ball <= BALLS; ball++) {
      expect(game.number).toBe(ball);
      game.bonus = 1000;
      lose(game);
      if (ball < BALLS) {
        run(game, 2);
        start(game);
      }
    }
    expect(game.over).toBe(true);
    expect(game.best).toBe(game.score);
    expect(game.events).toContainEqual({ type: 'over', record: true });
    const { best } = game;
    run(game, 2);
    start(game);
    expect([game.over, game.number, game.best]).toEqual([false, 1, best]);
    expect(game.score).toBeLessThan(best);
  });

  it('gives an early loss back once per ball', () => {
    const game = playing();
    game.saver = SAVER_SECONDS;
    lose(game);
    expect(game.events.some(({ type }) => type === 'saved')).toBe(true);
    run(game, 2);
    expect([game.number, game.machine.loaded, game.saving]).toEqual([1, true, false]);
    game.saver = SAVER_SECONDS;
    lose(game);
    run(game, 3);
    expect(game.number).toBe(2);
  });

  it('tilts after too many nudges: no flippers, points or bonus until the next ball', () => {
    const game = playing();
    game.bonus = 1000;
    for (let i = 0; i < 4; i++) game.nudge(1);
    expect(game.tilted).toBe(true);
    const { score } = game;
    game.press(0, true);
    run(game, 0.2);
    expect(game.machine.table.flippers[0].angle).toBeLessThan(0);
    game.press(0, false);
    hitBank(game, 0);
    lose(game);
    expect(game.score).toBe(score);
    run(game, 2.5);
    expect([game.tilted, game.machine.powered, game.number]).toEqual([false, true, 2]);
  });

  it('plays out the same way from the same seed', () => {
    const play = () => {
      const game = new Game(new Machine(seeded(87)));
      const pilot = new Pilot(seeded(87));
      while (!game.over) {
        pilot.step(game);
        game.step();
      }
      return [game.score, game.machine.steps];
    };
    expect(play()).toEqual(play());
  });
});
