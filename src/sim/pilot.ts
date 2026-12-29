// Plays by itself, for ?demo=1 and for the tests. It only ever does what a player can do: pull, flip, wait.
import type { Game } from '../game.ts';
import { at, PIVOT } from './layout.ts';
import { STEP } from './machine.ts';
import { GRAVITY, RADIUS } from './physics.ts';

/** How far ahead it looks: about the time a flipper needs to come up. */
const AHEAD = 0.055;
const HOLD = 0.2;

export class Pilot {
  private readonly random: () => number;
  private readonly hold = [0, 0];
  private pull = -0.8;
  private power = 0;
  /** Distance from the pivot at which it means to hit the ball; this decides where the shot goes. */
  private aim = 0.8;

  constructor(random: () => number) {
    this.random = random;
  }

  /** Call before each game step. */
  step(game: Game): void {
    const { machine } = game;
    const { ball } = machine;
    if (machine.loaded) this.shoot(game);

    ([0, 1] as const).forEach((side) => {
      this.hold[side] -= STEP;
      const pivot = at(side ? 1 : -1, PIVOT);
      const inward = (ball.x + ball.vx * AHEAD - pivot.x) * (side ? -1 : 1);
      const y = ball.y + ball.vy * AHEAD - (GRAVITY * AHEAD * AHEAD) / 2;
      // Height of the ball above the flipper as it lies.
      const above = y - (pivot.y - inward * 0.533) - RADIUS;
      const falling = ball.vy < -2.5;
      const due = ball.place === 'field' && inward > (falling ? 0.25 : this.aim) && inward < 1.5 && above < 0.3 && above > -0.45 && ball.vy < 1;
      if (due && this.hold[side] < -0.12) {
        this.hold[side] = HOLD;
        this.aim = 0.6 + this.random() * 0.55;
      }
      game.press(side, this.hold[side] > 0);
    });
  }

  private shoot({ machine }: Game): void {
    if (this.pull <= -0.8) this.power = 0.45 + this.random() * 0.55;
    this.pull += STEP;
    if (this.pull < 0) return;
    const share = Math.min(1, this.pull / 0.7);
    machine.pull(this.power * share * share * (3 - 2 * share));
    if (this.pull < 0.85) return;
    machine.release();
    this.pull = -0.8;
  }
}
