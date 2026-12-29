// The table as a mechanism: ball, plunger, flippers, sensors and the star hole. It knows nothing about points.
import {
  APRON_Y, BALL_ON_PLUNGER, buildTable, DIVIDER_X, FIELD, GATE, GUTTERS, HOLE, LANE_FLOOR, LANE_X, SPINNER, SWING,
  type Table, TOP_LANES,
} from './layout.ts';
import { type Body, type Impact, RADIUS, Solver, SUBSTEP } from './physics.ts';

export const SUBSTEPS = 4;
export const STEP = SUBSTEP * SUBSTEPS;

/** Ball speed off a fully drawn plunger. */
export const TOP_SPEED = 20;
/** Two launches at the same pull never leave at quite the same speed. */
const JITTER = 0.008;
const SPRING = 3200;
const SPRING_LOSS = 26;
/** Flipper speeds in radians per second: the coil on the way up, a spring on the way down. */
const FLIP = { up: 13.5, down: 11, force: 700 } as const;
const NUDGE = { x: 0.9, y: 1.3 } as const;
/** The hole lets a ball fly over when it is faster than this. */
const HOLE_SPEED = 13;
const HOLE_SECONDS = 1.1;
/** Coil that throws the ball out of the hole, towards the left flipper. */
const EJECT = { x: -4.9, y: -2 } as const;
const FEED_SECONDS = 0.45;
const STUCK_AFTER = 1.2;

export type Place = 'away' | 'feeding' | 'lane' | 'field' | 'hole';

export interface Ball extends Body {
  place: Place;
  /** Position one step ago, for drawing between steps. */
  px: number;
  py: number;
}

export type MachineEvent =
  | (Impact & { type: 'hit'; x: number; y: number })
  | { type: 'launch'; power: number; loaded: boolean }
  | { type: 'gate' }
  | { type: 'fed' }
  | { type: 'flip'; side: -1 | 1; up: boolean }
  | { type: 'target'; id: number }
  | { type: 'lane'; id: number }
  | { type: 'gutter'; id: number }
  /** Half a turn of the spinner. */
  | { type: 'spin' }
  | { type: 'hole' }
  | { type: 'eject' }
  | { type: 'drain' };

export class Machine {
  readonly ball: Ball = { x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, ax: 0, still: 0, rolling: 0, place: 'away' };
  readonly table: Table = buildTable();
  /** Whether each flipper's button is down: left, right. */
  readonly pressed: [boolean, boolean] = [false, false];
  /** Without power the flippers hang down whatever the player does. */
  powered = true;
  events: MachineEvent[] = [];
  /** 0 at rest, 1 fully drawn. Swings slightly negative as the spring rings. */
  plunger = 0;
  /** Angle of the spinner in half turns, and its speed. */
  spinner = 0;
  steps = 0;

  private readonly random: () => number;
  private readonly solver: Solver;
  private spin = 0;
  private plungerSpeed = 0;
  private held = false;
  private shot = 0;
  /** Seconds the ball has been in the hole or on its way to the lane. */
  private waited = 0;

  constructor(random: () => number) {
    this.random = random;
    this.solver = new Solver(this.table.colliders, this.table.flippers, this.ball, (impact) => this.hit(impact));
  }

  /** The ball lies on the plunger. */
  get loaded(): boolean {
    return this.ball.place === 'lane' && this.ball.y < LANE_FLOOR + RADIUS + 0.06;
  }

  /** Rolls the ball from under the apron into the shooter lane. */
  serve(): void {
    Object.assign(this.ball, { place: 'feeding', vx: 0, vy: 0, ax: 0, still: 0, rolling: 0, x: DIVIDER_X - 0.5, y: BALL_ON_PLUNGER.y });
    this.ball.px = this.ball.x;
    this.ball.py = this.ball.y;
    this.waited = 0;
    this.table.gate.off = true;
  }

  /** Raises the fallen targets among `ids`. */
  raise(ids: readonly number[]): void {
    for (const id of ids) this.table.targets[id].off = false;
  }

  /** Holds the plunger drawn back by `amount`, from 0 to 1. */
  pull(amount: number): void {
    this.held = true;
    this.plunger = Math.min(1, Math.max(0, amount));
    this.plungerSpeed = 0;
  }

  release(): void {
    if (!this.held) return;
    this.held = false;
    this.shot = this.plunger;
  }

  /** Jolts the case. */
  nudge(direction: -1 | 1): void {
    if (this.ball.place !== 'field') return;
    this.ball.vx += direction * NUDGE.x;
    this.ball.vy += NUDGE.y;
  }

  step(): void {
    this.steps++;
    const { ball } = this;
    ball.px = ball.x;
    ball.py = ball.y;
    for (let i = 0; i < SUBSTEPS; i++) {
      this.swing();
      this.drive();
      if (ball.place === 'lane' || ball.place === 'field') {
        // The tip of the plunger is slightly dished.
        ball.ax = this.loaded ? (LANE_X - ball.x) * 60 - ball.vx * 9 : 0;
        const { x, y } = ball;
        this.solver.step();
        this.sense(x, y);
      }
      for (const flipper of this.table.flippers) flipper.angle += flipper.rate * SUBSTEP;
    }
    this.wait();
    this.whirl();
  }

  /** The plunger flies forward on its spring, strikes at the rest position and rings down. */
  private swing(): void {
    if (this.held || (this.plunger === 0 && this.plungerSpeed === 0)) return;
    this.plungerSpeed -= (SPRING * this.plunger + SPRING_LOSS * this.plungerSpeed) * SUBSTEP;
    this.plunger += this.plungerSpeed * SUBSTEP;
    if (this.plunger <= 0 && this.shot > 0) {
      const { loaded, shot } = this;
      if (loaded) {
        this.ball.vx = 0;
        // A soft shot still goes most of the way, so nearly every pull puts the ball in play.
        this.ball.vy = TOP_SPEED * Math.sqrt(Math.sqrt(shot)) * (1 + (this.random() * 2 - 1) * JITTER);
      }
      this.events.push({ type: 'launch', power: shot, loaded });
      this.shot = 0;
    }
    if (this.plunger < -0.1) {
      this.plunger = -0.1;
      this.plungerSpeed *= -0.4;
    }
    if (Math.abs(this.plunger) < 0.002 && Math.abs(this.plungerSpeed) < 0.1) this.plunger = this.plungerSpeed = 0;
  }

  /** Sets how far each flipper turns during this substep. */
  private drive(): void {
    this.table.flippers.forEach((flipper, i) => {
      const up = this.pressed[i] && this.powered;
      const goal = up ? SWING.up : SWING.rest;
      if (flipper.angle === goal && flipper.rate === 0) return;
      const starting = up ? flipper.rate <= 0 : flipper.rate >= 0;
      if (starting && Math.abs(goal - flipper.angle) > 0.1) this.events.push({ type: 'flip', side: flipper.side, up });
      const speed = Math.min(up ? FLIP.up : FLIP.down, (starting ? 0 : Math.abs(flipper.rate)) + FLIP.force * SUBSTEP);
      const room = goal - flipper.angle;
      const stride = Math.min(speed * SUBSTEP, Math.abs(room));
      flipper.rate = stride < 1e-9 ? 0 : (Math.sign(room) * stride) / SUBSTEP;
      if (flipper.rate === 0) flipper.angle = goal;
    });
  }

  /** Everything the ball rolls over, given where it was before this substep. */
  private sense(fromX: number, fromY: number): void {
    const { ball } = this;
    if (ball.place === 'lane') {
      const past = (ball.x - GATE.ax) * GATE.nx + (ball.y - GATE.ay) * GATE.ny;
      const inward = DIVIDER_X - RADIUS;
      // Either clear of the gate, or tipped over the end of the rail right next to it.
      const tipped = ball.y > FIELD.archY && ball.x * ball.x + (ball.y - FIELD.archY) * (ball.y - FIELD.archY) < inward * inward;
      if (tipped || (past > RADIUS + 0.03 && ball.y > GATE.ay)) {
        ball.place = 'field';
        this.table.gate.off = false;
        this.events.push({ type: 'gate' });
      }
      return;
    }
    const crossed = (y: number) => (fromY - y) * (ball.y - y) <= 0 && fromY !== ball.y;
    const middle = (fromX + ball.x) / 2;
    TOP_LANES.forEach(({ x, y }, id) => {
      if (crossed(y) && Math.abs(middle - x) < 0.32) this.events.push({ type: 'lane', id });
    });
    GUTTERS.forEach(({ x, y }, id) => {
      if (crossed(y) && Math.abs(middle - x) < 0.27) this.events.push({ type: 'gutter', id });
    });
    if (crossed(SPINNER.y) && middle < SPINNER.right) this.spin = ball.vy;

    const speed = ball.vx * ball.vx + ball.vy * ball.vy;
    const [hx, hy] = [ball.x - HOLE.x, ball.y - HOLE.y];
    if (speed < HOLE_SPEED * HOLE_SPEED && hx * hx + hy * hy < HOLE.radius * HOLE.radius) {
      Object.assign(ball, { place: 'hole', x: HOLE.x, y: HOLE.y, vx: 0, vy: 0, rolling: 0 });
      this.waited = 0;
      this.events.push({ type: 'hole' });
    } else if (ball.y < APRON_Y - RADIUS) {
      Object.assign(ball, { place: 'away', vx: 0, vy: 0, rolling: 0 });
      this.events.push({ type: 'drain' });
    } else if (ball.still > STUCK_AFTER && !this.table.flippers.some(({ angle }) => angle > 0)) {
      ball.still = 0;
      ball.vx = (this.random() - 0.5) * 4;
      ball.vy = 1.5;
    }
  }

  private wait(): void {
    const { ball } = this;
    this.waited += STEP;
    if (ball.place === 'feeding') {
      const share = Math.min(1, this.waited / FEED_SECONDS);
      ball.x = DIVIDER_X - 0.5 + (LANE_X - DIVIDER_X + 0.5) * share * (2 - share);
      if (share < 1) return;
      ball.place = 'lane';
      this.events.push({ type: 'fed' });
    } else if (ball.place === 'hole' && this.waited > HOLE_SECONDS) {
      ball.place = 'field';
      ball.x = HOLE.x - HOLE.radius - 0.02;
      ball.vx = EJECT.x + (this.random() - 0.5) * 0.7;
      ball.vy = EJECT.y;
      this.events.push({ type: 'eject' });
    }
  }

  private whirl(): void {
    const before = Math.floor(this.spinner);
    this.spinner += this.spin * STEP;
    this.spin *= 0.985;
    if (Math.abs(this.spin) < 0.6) this.spin = 0;
    // Comes to rest hanging straight down.
    if (this.spin === 0) this.spinner += (Math.round(this.spinner) - this.spinner) * 0.15;
    else if (Math.floor(this.spinner) !== before) this.events.push({ type: 'spin' });
  }

  private hit(impact: Impact): void {
    const { x, y } = this.ball;
    this.events.push({ type: 'hit', ...impact, x, y });
    if (impact.surface !== 'target') return;
    this.table.targets[impact.id].off = true;
    this.events.push({ type: 'target', id: impact.id });
  }
}

