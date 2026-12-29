// Points, balls, bonus and tilt, on top of the bare mechanism.
import { BANK, GUTTERS, HOLE, TARGETS, TOP_LANES } from './sim/layout.ts';
import { type Machine, type MachineEvent, STEP } from './sim/machine.ts';

export const BALLS = 3;
export const POINTS = {
  bumper: 100, sling: 50, spin: 100, lane: 500, lanes: 2000, target: 500, bank: 3000, hole: 2000, jackpot: 10000, inner: 200, outer: 1000,
} as const;
/** Added to the bonus for every target, lane and hole; the bonus is paid out when the ball is lost. */
const BONUS = 200;
export const TOP_MULTIPLIER = 5;
/** A ball lost this soon after the shot comes back for free, once per ball. */
export const SAVER_SECONDS = 10;
/** Nudges in quick succession; one more switches the flippers off until the ball is lost. */
const TILT_LIMIT = 3;
const CALM_PER_SECOND = 0.5;
/** Seconds between losing a ball and the next one. */
const PAUSE = 1.7;
const BANK_PAUSE = 0.7;

export type GameEvent =
  | MachineEvent
  | { type: 'score'; value: number; x: number; y: number; label: 'plain' | 'bank' | 'lanes' | 'hole' | 'jackpot' }
  | { type: 'bank'; side: number }
  | { type: 'multiplier'; value: number }
  | { type: 'saved' }
  | { type: 'bonus'; value: number }
  | { type: 'nudge'; direction: -1 | 1 }
  | { type: 'tilt' }
  | { type: 'over'; record: boolean };

export class Game {
  readonly machine: Machine;
  score = 0;
  best: number;
  /** The ball being played, from 1. */
  number = 1;
  bonus = 0;
  multiplier = 1;
  over = false;
  tilted = false;
  /** Lamps of the three top lanes. */
  readonly lanes: boolean[] = TOP_LANES.map(() => false);
  /** The star hole pays the jackpot. */
  lit = false;
  /** Seconds left in which a lost ball comes back. */
  saver = 0;
  events: GameEvent[] = [];
  private agitation = 0;
  private record = false;
  private saverUsed = false;
  private started = false;
  private pause = 0;
  private readonly resetting = [0, 0];

  constructor(machine: Machine, best = 0) {
    this.machine = machine;
    this.best = best;
    machine.serve();
  }

  /** Whether the saver lamp is on: ready before the shot, then running down. */
  get saving(): boolean {
    return !this.over && !this.saverUsed && (!this.started || this.saver > 0);
  }

  press(side: 0 | 1, down: boolean): void {
    if (this.machine.pressed[side] === down) return;
    this.machine.pressed[side] = down;
    // The flippers also move the lit lanes along, so a good player can steer the lamps to the ball.
    if (!down || !this.machine.powered) return;
    if (side === 0) this.lanes.push(this.lanes.shift()!);
    else this.lanes.unshift(this.lanes.pop()!);
  }

  nudge(direction: -1 | 1): void {
    if (this.tilted || this.machine.ball.place !== 'field') return;
    this.agitation++;
    this.events.push({ type: 'nudge', direction });
    if (this.agitation > TILT_LIMIT) {
      this.tilted = true;
      this.machine.powered = false;
      this.bonus = 0;
      this.events.push({ type: 'tilt' });
    } else this.machine.nudge(direction);
  }

  /** A new game from the first ball, at any time. */
  restart(): void {
    this.score = 0;
    this.number = 1;
    this.over = this.record = this.lit = false;
    this.lanes.fill(false);
    this.machine.raise(TARGETS.map((_, id) => id));
    this.resetting.fill(0);
    this.deal();
    this.machine.serve();
  }

  step(): void {
    this.agitation = Math.max(0, this.agitation - CALM_PER_SECOND * STEP);
    const { machine } = this;
    if (this.started && machine.ball.place === 'field') this.saver = Math.max(0, this.saver - STEP);
    this.resetting.forEach((left, side) => {
      if (left <= 0) return;
      this.resetting[side] = left - STEP;
      if (this.resetting[side] <= 0) machine.raise(TARGETS.map((_, id) => id).filter((id) => Math.floor(id / BANK) === side));
    });
    if (this.pause > 0 && (this.pause -= STEP) <= 0) {
      if (this.started) {
        this.number++;
        this.deal();
      }
      machine.serve();
    }
    machine.step();
    const { events } = machine;
    machine.events = [];
    for (const event of events) {
      this.events.push(event);
      this.judge(event);
    }
  }

  private deal(): void {
    this.bonus = this.agitation = this.saver = this.pause = 0;
    this.multiplier = 1;
    this.saverUsed = this.started = this.tilted = false;
    this.machine.powered = true;
  }

  private judge(event: MachineEvent): void {
    const { machine } = this;
    switch (event.type) {
      case 'launch':
        if (event.loaded && this.over) {
          this.score = 0;
          this.number = 1;
          this.over = this.record = this.lit = false;
          this.deal();
        }
        break;
      case 'gate':
        if (!this.started) this.saver = SAVER_SECONDS;
        this.started = true;
        break;
      case 'hit':
        if (event.surface === 'bumper') this.add(POINTS.bumper, event.x, event.y);
        else if (event.surface === 'sling') this.add(POINTS.sling, event.x, event.y);
        break;
      case 'spin':
        this.add(POINTS.spin);
        break;
      case 'target':
        this.target(event.id);
        break;
      case 'lane':
        this.lane(event.id);
        break;
      case 'gutter':
        this.add(GUTTERS[event.id].outer ? POINTS.outer : POINTS.inner, GUTTERS[event.id].x, GUTTERS[event.id].y);
        break;
      case 'hole':
        this.add(this.lit ? POINTS.jackpot : POINTS.hole, HOLE.x, HOLE.y, this.lit ? 'jackpot' : 'hole');
        this.raiseBonus();
        this.lit = false;
        break;
      case 'drain':
        this.drain(machine);
        break;
    }
  }

  private target(id: number): void {
    const { x, y, side } = TARGETS[id];
    this.raiseBonus();
    const bank = side < 0 ? 0 : 1;
    const down = this.machine.table.targets.slice(bank * BANK, (bank + 1) * BANK).every(({ off }) => off);
    this.add(down ? POINTS.bank : POINTS.target, x, y, down ? 'bank' : 'plain');
    if (!down) return;
    this.lit = true;
    this.resetting[bank] = BANK_PAUSE;
    this.events.push({ type: 'bank', side });
  }

  private lane(id: number): void {
    const { x, y } = TOP_LANES[id];
    this.raiseBonus();
    this.lanes[id] = true;
    const full = this.lanes.every(Boolean);
    this.add(full ? POINTS.lanes : POINTS.lane, x, y, full ? 'lanes' : 'plain');
    if (!full) return;
    this.lanes.fill(false);
    this.multiplier = Math.min(TOP_MULTIPLIER, this.multiplier + 1);
    this.events.push({ type: 'multiplier', value: this.multiplier });
  }

  private raiseBonus(): void {
    if (!this.tilted) this.bonus += BONUS;
  }

  private drain(machine: Machine): void {
    if (this.saver > 0 && !this.saverUsed && !this.tilted) {
      this.saverUsed = true;
      this.events.push({ type: 'saved' });
      machine.serve();
      return;
    }
    if (this.bonus > 0) {
      const value = this.bonus * this.multiplier;
      this.count(value);
      this.events.push({ type: 'bonus', value });
    }
    if (this.number < BALLS) {
      this.pause = PAUSE;
      return;
    }
    this.over = true;
    this.started = this.tilted = false;
    this.machine.powered = true;
    this.lanes.fill(false);
    machine.raise(TARGETS.map((_, id) => id));
    this.events.push({ type: 'over', record: this.record });
    this.pause = PAUSE;
  }

  private add(value: number, x = 0, y = 0, label: 'plain' | 'bank' | 'lanes' | 'hole' | 'jackpot' = 'plain'): void {
    if (this.tilted || this.over) return;
    this.count(value);
    if (x || y) this.events.push({ type: 'score', value, x, y, label });
  }

  private count(value: number): void {
    this.score += value;
    if (this.score <= this.best) return;
    this.best = this.score;
    this.record = true;
  }
}
