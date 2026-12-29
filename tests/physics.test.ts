import { describe, expect, it } from 'vitest';
import { Game } from '../src/game.ts';
import { at, BUMPERS, FIELD, GUIDE, HOLE, MIDDLE, PIVOT, SWING } from '../src/sim/layout.ts';
import { Machine, STEP } from '../src/sim/machine.ts';
import { BAT, batGap, RADIUS } from '../src/sim/physics.ts';
import { Pilot } from '../src/sim/pilot.ts';
import { seeded } from '../src/sim/random.ts';

const place = (machine: Machine, x: number, y: number, vx = 0, vy = 0) =>
  Object.assign(machine.ball, { place: 'field', x: MIDDLE + x, y, vx, vy });
const run = (machine: Machine, seconds: number) => {
  for (let t = 0; t < seconds; t += STEP) machine.step();
};
/** The ball rolls to rest between a raised left flipper and its guide. */
const cradled = () => {
  const machine = new Machine(seeded(1));
  machine.pressed[0] = true;
  place(machine, -2.3, -2.6);
  run(machine, 4);
  return machine;
};

describe('the ball', () => {
  it('never passes through anything in 40 automatic games', () => {
    for (let seed = 0; seed < 40; seed++) {
      const game = new Game(new Machine(seeded(seed)));
      const pilot = new Pilot(seeded(seed + 500));
      const { ball, table } = game.machine;
      while (!game.over) {
        pilot.step(game);
        game.step();
        expect(game.machine.steps * STEP).toBeLessThan(1200);
        if (ball.place !== 'field') continue;
        const { x, y } = ball;
        expect(Math.abs(x)).toBeLessThan(FIELD.right - RADIUS + 0.01);
        if (y > FIELD.archY) expect(Math.hypot(x, y - FIELD.archY)).toBeLessThan(FIELD.archRadius - RADIUS + 0.01);
        for (const bumper of BUMPERS) expect(Math.hypot(x - bumper.x, y - bumper.y)).toBeGreaterThan(0.4 + RADIUS - 0.01);
        for (const flipper of table.flippers) {
          expect(batGap(flipper, flipper.angle, x - flipper.x, y - flipper.y, { x: 0, y: 0 })).toBeGreaterThan(RADIUS - 0.03);
        }
      }
    }
  });

  it('is thrown off a flipper that swings through it, wherever it lies and however fast it falls', () => {
    for (let along = 0.3; along < 1.2; along += 0.05) {
      for (const speed of [0, -4, -12, -25]) {
        const machine = new Machine(seeded(1));
        const x = -PIVOT[0] + along;
        place(machine, x, PIVOT[1] - along * 0.53 + RADIUS + 0.3, 0, speed);
        machine.pressed[0] = true;
        run(machine, 0.12);
        const { ball } = machine;
        expect(ball.place).toBe('field');
        // Over the raised flipper, or already past its tip and higher than its pivot.
        const reach = ball.x - MIDDLE + PIVOT[0];
        expect(ball.y).toBeGreaterThan(PIVOT[1] + (reach < BAT.length ? reach * Math.tan(SWING.up) : 0));
      }
    }
  });

  it('rests on a raised flipper and rolls off when it is lowered', () => {
    const machine = cradled();
    expect(Math.hypot(machine.ball.vx, machine.ball.vy)).toBeLessThan(0.05);
    expect(machine.ball.y).toBeGreaterThan(at(-1, GUIDE[2]).y);
    machine.pressed[0] = false;
    run(machine, 2);
    expect(machine.ball.place).toBe('away');
  });

  it('reaches the upper half and the star hole from a flipper', () => {
    let hole = 0;
    let highest = -9;
    for (let wait = 30; wait < 50; wait++) {
      const machine = cradled();
      machine.pressed[0] = false;
      run(machine, wait * STEP);
      machine.pressed[0] = true;
      for (let t = 0; t < 1.2; t += STEP) {
        machine.step();
        highest = Math.max(highest, machine.ball.y);
      }
      hole += Number(machine.events.some(({ type }) => type === 'hole'));
    }
    expect(highest).toBeGreaterThan(HOLE.y + 1.5);
    expect(hole).toBeGreaterThan(0);
  });
});

describe('the plunger', () => {
  const shoot = (power: number) => {
    const machine = new Machine(seeded(3));
    machine.serve();
    run(machine, 1);
    expect(machine.loaded).toBe(true);
    machine.pull(power);
    machine.step();
    machine.release();
    run(machine, 1.6);
    return machine;
  };

  it('puts the ball in play from a third of the way', () => {
    for (const power of [0.33, 0.5, 0.75, 1]) expect(shoot(power).events.some(({ type }) => type === 'gate')).toBe(true);
  });

  it('picks the top lane by how far it is pulled', () => {
    const lane = (power: number) => {
      const machine = shoot(power);
      run(machine, 1);
      return machine.events.find((event) => event.type === 'lane')?.id;
    };
    expect([0.5, 0.85].map(lane)).toEqual([0, 1]);
  });

  it('gets the ball back after a feeble pull', () => {
    const machine = shoot(0.05);
    expect(machine.events.some(({ type }) => type === 'gate')).toBe(false);
    run(machine, 3);
    expect(machine.loaded).toBe(true);
  });
});
