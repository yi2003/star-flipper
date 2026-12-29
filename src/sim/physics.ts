// One steel ball on a tilted plane, solved by continuous collision detection: within a step the ball travels to
// the exact moment of the next contact, bounces, and carries on. Flippers turn during the step as well, and the
// ball is never moved past one, so neither can jump through the other.
//
// Only + - * / and sqrt are used here. Every browser rounds those the same way, which keeps the demo repeatable.

export type Surface = 'wall' | 'arch' | 'post' | 'wire' | 'floor' | 'gate' | 'bumper' | 'sling' | 'target' | 'flipper';

interface Common {
  surface: Surface;
  /** Half the thickness of the material. */
  thick: number;
  /** Share of the impact speed that comes back. */
  bounce: number;
  /** Which bumper, slingshot, target or flipper this is. */
  id: number;
  /** A coil that throws the ball off with at least this speed. */
  kick?: number;
  /** Out of the ball's way: a fallen target, or the gate while the ball comes up the lane. */
  off?: boolean;
}

export interface Circle extends Common { shape: 'circle'; x: number; y: number }
export interface Segment extends Common { shape: 'segment'; ax: number; ay: number; bx: number; by: number }
/** The part of a circle around (x, y) whose direction is within acos(`cosHalf`) of the unit vector (mx, my). */
export interface Arc extends Common {
  shape: 'arc'; x: number; y: number; radius: number; mx: number; my: number; cosHalf: number;
}
export type Collider = Circle | Segment | Arc;

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Extra sideways acceleration on top of gravity. */
  ax: number;
  /** Seconds spent practically still. */
  still: number;
  /** Fastest contact with the arch during the last step, for the rolling sound. */
  rolling: number;
}

/** A bat that is round at both ends, thick at the pivot and slim at the tip. */
export interface Flipper {
  /** -1 on the left, 1 on the right. */
  side: -1 | 1;
  x: number;
  y: number;
  /** Above the horizontal, whichever way the flipper points. */
  angle: number;
  /** How fast the angle grows during the current step. */
  rate: number;
}

export interface Impact {
  surface: Surface;
  id: number;
  /** Speed of the ball towards the surface. */
  speed: number;
}

export const RADIUS = 0.17;
export const SUBSTEP = 1 / 240;
export const GRAVITY = 10.5;
export const BAT = { length: 1.24, pivot: 0.17, tip: 0.1 } as const;

/** Impacts slower than this do not bounce, so the ball can come to rest. */
const SOFT = 0.3;
/** Slowest touch that sets off a coil. */
const TRIGGER = 0.7;
const DRAG = 1 - 0.08 * SUBSTEP;
const GRIP = 0.99;
/** Rubber gives a flipper a good hold on a slow ball and lets a fast one bounce. */
const BAT_BOUNCE = 0.36;
/** A ball squeezed into more contacts than this within one step is jammed, and stands still until the next. */
const MAX_CONTACTS = 24;
const PARTING = -1e-9;
const STILL_SPEED = 0.09;
/** The ball counts as touching a flipper within this distance. */
const TOUCH = 1e-4;

/** Contact found by the last successful sweep. */
const hit = { time: 0, nx: 0, ny: 0 };

function sweepCircle(px: number, py: number, vx: number, vy: number, radius: number, limit: number): boolean {
  const b = px * vx + py * vy;
  if (b >= 0) return false;
  const gap = px * px + py * py - radius * radius;
  let time = 0;
  if (gap > 0) {
    const a = vx * vx + vy * vy;
    const root = b * b - a * gap;
    if (root < 0) return false;
    time = (-b - Math.sqrt(root)) / a;
    if (time > limit) return false;
  }
  const nx = px + vx * time;
  const ny = py + vy * time;
  const length = Math.sqrt(nx * nx + ny * ny);
  if ((vx * nx + vy * ny) / length > PARTING) return false;
  hit.time = time;
  hit.nx = nx / length;
  hit.ny = ny / length;
  return true;
}

function sweepSegment(body: Body, s: Segment, limit: number): boolean {
  const reach = RADIUS + s.thick;
  const ex = s.bx - s.ax;
  const ey = s.by - s.ay;
  const length = Math.sqrt(ex * ex + ey * ey);
  let nx = -ey / length;
  let ny = ex / length;
  const px = body.x - s.ax;
  const py = body.y - s.ay;
  let distance = px * nx + py * ny;
  if (distance < 0) {
    distance = -distance;
    nx = -nx;
    ny = -ny;
  }
  const speed = body.vx * nx + body.vy * ny;
  if (speed < PARTING) {
    const time = distance > reach ? (distance - reach) / -speed : 0;
    if (time > limit) return false;
    const along = ((px + body.vx * time) * ex + (py + body.vy * time) * ey) / length;
    if (along >= 0 && along <= length) {
      hit.time = time;
      hit.nx = nx;
      hit.ny = ny;
      return true;
    }
  }
  // Past the ends the segment is round.
  const first = sweepCircle(px, py, body.vx, body.vy, reach, limit);
  const { time, nx: fx, ny: fy } = hit;
  if (sweepCircle(body.x - s.bx, body.y - s.by, body.vx, body.vy, reach, first ? time : limit)) return true;
  if (first) {
    hit.time = time;
    hit.nx = fx;
    hit.ny = fy;
  }
  return first;
}

function sweepArc(body: Body, arc: Arc, limit: number): boolean {
  const px = body.x - arc.x;
  const py = body.y - arc.y;
  const { vx, vy } = body;
  const covers = (x: number, y: number) => x * arc.mx + y * arc.my >= arc.cosHalf * Math.sqrt(x * x + y * y);
  let found = false;
  let [time, nx, ny] = [limit, 0, 0];

  // From outside, against the convex face.
  if (sweepCircle(px, py, vx, vy, arc.radius + RADIUS + arc.thick, limit) && px * px + py * py > arc.radius * arc.radius && covers(hit.nx, hit.ny)) {
    found = true;
    ({ time, nx, ny } = hit);
  }

  // From inside, against the hollow face.
  const reach = arc.radius - RADIUS - arc.thick;
  const a = vx * vx + vy * vy;
  if (a > 0) {
    const b = px * vx + py * vy;
    const gap = px * px + py * py - reach * reach;
    const root = b * b - a * gap;
    let inner = -1;
    if (gap >= 0 && b > 0 && px * px + py * py <= arc.radius * arc.radius && covers(px, py)) inner = 0;
    else if (root >= 0) inner = (-b + Math.sqrt(root)) / a;
    if (inner >= 0 && inner <= time) {
      const x = px + vx * inner;
      const y = py + vy * inner;
      const length = Math.sqrt(x * x + y * y);
      if (length > 0 && covers(x, y) && (vx * x + vy * y) / length > -PARTING) {
        found = true;
        time = inner;
        nx = -x / length;
        ny = -y / length;
      }
    }
  }
  if (found) {
    hit.time = time;
    hit.nx = nx;
    hit.ny = ny;
  }
  return found;
}

function sweep(body: Body, collider: Collider, limit: number): boolean {
  if (collider.shape === 'segment') return sweepSegment(body, collider, limit);
  if (collider.shape === 'arc') return sweepArc(body, collider, limit);
  return sweepCircle(body.x - collider.x, body.y - collider.y, body.vx, body.vy, RADIUS + collider.thick, limit);
}

/** Sine and cosine for the small angles of a flipper; Math.sin may differ between browsers. */
export function turn(angle: number): { cos: number; sin: number } {
  const s = angle * angle;
  return {
    sin: angle * (1 - (s / 6) * (1 - (s / 20) * (1 - (s / 42) * (1 - s / 72)))),
    cos: 1 - (s / 2) * (1 - (s / 12) * (1 - (s / 30) * (1 - s / 56))),
  };
}

/** Distance from the point (px, py), relative to the pivot, to the edge of the bat; `out` receives the way out. */
export function batGap(flipper: Flipper, angle: number, px: number, py: number, out: { x: number; y: number }): number {
  const { length, pivot, tip } = BAT;
  const { cos, sin } = turn(angle);
  const dx = -flipper.side * cos;
  const along = px * dx + py * sin;
  const signed = py * dx - px * sin;
  const away = signed < 0 ? -1 : 1;
  const across = signed * away;
  const taper = (pivot - tip) / length;
  const lean = Math.sqrt(1 - taper * taper);
  const reach = along * lean - across * taper;
  let [forward, outward, gap] = [taper, lean, across * lean + along * taper - pivot];
  if (reach < 0 || reach > lean * length) {
    const from = reach < 0 ? along : along - length;
    const far = Math.sqrt(from * from + across * across) || 1e-9;
    forward = from / far;
    outward = across / far;
    gap = far - (reach < 0 ? pivot : tip);
  }
  outward *= away;
  out.x = dx * forward - sin * outward;
  out.y = sin * forward + dx * outward;
  return gap;
}

const way = { x: 0, y: 0 };

/**
 * Both the ball and the flipper move, so this closes in on the contact: the gap divided by the fastest they can
 * possibly approach is always a safe time to skip.
 */
function sweepFlipper(body: Body, flipper: Flipper, elapsed: number, limit: number): boolean {
  const fastest = Math.sqrt(body.vx * body.vx + body.vy * body.vy) + (flipper.rate < 0 ? -flipper.rate : flipper.rate) * (BAT.length + BAT.tip);
  let time = 0;
  while (time <= limit) {
    const px = body.x + body.vx * time - flipper.x;
    const py = body.y + body.vy * time - flipper.y;
    const gap = batGap(flipper, flipper.angle + flipper.rate * (elapsed + time), px, py, way) - RADIUS;
    if (gap < TOUCH) {
      if (closing(body, flipper, px, py, way.x, way.y) < PARTING) {
        hit.time = time;
        hit.nx = way.x;
        hit.ny = way.y;
        return true;
      }
      time += SUBSTEP / 16;
    } else {
      if (fastest === 0) return false;
      time += gap / fastest + 1e-7;
    }
  }
  return false;
}

/** Speed at which the ball leaves the spot of the flipper it is next to; negative when they approach. */
function closing(body: Body, flipper: Flipper, px: number, py: number, nx: number, ny: number): number {
  const spin = -flipper.side * flipper.rate;
  const rx = px - nx * RADIUS;
  const ry = py - ny * RADIUS;
  return (body.vx + spin * ry) * nx + (body.vy - spin * rx) * ny;
}

export class Solver {
  /** The last thing the ball leaned on during this step, as a direction. */
  private lean: { x: number; y: number } | undefined;
  private readonly colliders: readonly Collider[];
  private readonly flippers: readonly Flipper[];
  private readonly body: Body;
  private readonly report: (impact: Impact) => void;

  constructor(colliders: readonly Collider[], flippers: readonly Flipper[], body: Body, report: (impact: Impact) => void) {
    this.colliders = colliders;
    this.flippers = flippers;
    this.body = body;
    this.report = report;
  }

  /** Moves the ball by one substep. The caller turns the flippers by `rate` afterwards. */
  step(): void {
    const { body } = this;
    this.lean = undefined;
    body.rolling = 0;
    body.vx = (body.vx + body.ax * SUBSTEP) * DRAG;
    body.vy = (body.vy - GRAVITY * SUBSTEP) * DRAG;

    let left = SUBSTEP;
    for (let contacts = 0; ; contacts++) {
      if (contacts > MAX_CONTACTS) {
        body.vx = body.vy = 0;
        break;
      }
      let time = left;
      let [nx, ny] = [0, 0];
      let against: Collider | Flipper | undefined;
      for (const collider of this.colliders) {
        if (collider.off || !sweep(body, collider, time) || (against && hit.time >= time)) continue;
        ({ time, nx, ny } = hit);
        against = collider;
      }
      for (const flipper of this.flippers) {
        if (!sweepFlipper(body, flipper, SUBSTEP - left, time) || (against && hit.time >= time)) continue;
        ({ time, nx, ny } = hit);
        against = flipper;
      }
      body.x += body.vx * time;
      body.y += body.vy * time;
      left -= time;
      if (!against) break;
      if ('shape' in against) this.bounce(against, nx, ny);
      else this.bat(against, SUBSTEP - left, nx, ny);
    }

    const moving = body.vx * body.vx + body.vy * body.vy > STILL_SPEED * STILL_SPEED;
    body.still = moving ? 0 : body.still + SUBSTEP;
  }

  private bounce(collider: Collider, nx: number, ny: number): void {
    const { body } = this;
    const { surface, bounce, id, kick } = collider;
    if (collider.shape === 'arc') this.seat(collider, nx, ny);
    const speed = -(body.vx * nx + body.vy * ny);
    const total = Math.sqrt(body.vx * body.vx + body.vy * body.vy);
    const soft = speed < SOFT;
    let back = soft ? 0 : speed * bounce;
    if (kick && speed > TRIGGER && back < kick) back = kick;
    const tx = body.vx + nx * speed;
    const ty = body.vy + ny * speed;
    const grip = soft ? 1 : GRIP;
    body.vx = tx * grip + nx * back;
    body.vy = ty * grip + ny * back;
    if (surface === 'arch') {
      if (total > body.rolling) body.rolling = total;
      // Rolling along the curve only turns the ball; it does not slow it down.
      if (soft || speed < total * 0.12) {
        const along = Math.sqrt(tx * tx + ty * ty);
        if (along > 0) {
          body.vx = (tx / along) * total;
          body.vy = (ty / along) * total;
        }
      }
    }
    if (soft) this.support(nx, ny);
    else this.report({ surface, id, speed });
  }

  private bat(flipper: Flipper, elapsed: number, nx: number, ny: number): void {
    const { body } = this;
    const gap = batGap(flipper, flipper.angle + flipper.rate * elapsed, body.x - flipper.x, body.y - flipper.y, way) - RADIUS;
    if (gap < 0) {
      body.x -= nx * gap;
      body.y -= ny * gap;
    }
    const speed = -closing(body, flipper, body.x - flipper.x, body.y - flipper.y, nx, ny);
    const soft = speed < SOFT;
    const push = speed * (soft ? 1 : 1 + BAT_BOUNCE);
    body.vx += nx * push;
    body.vy += ny * push;
    if (soft && flipper.rate === 0) this.support(nx, ny);
    if (!soft) this.report({ surface: 'flipper', id: flipper.side, speed });
  }

  /** Resting in a corner: two supports hold the ball between them. */
  private support(x: number, y: number): void {
    const { body, lean } = this;
    if (lean && body.vx * lean.x + body.vy * lean.y < 0) body.vx = body.vy = 0;
    this.lean = { x, y };
  }

  /**
   * A ball leaves a hollow curve along the tangent, which strays about a thousandth of a unit outside it per
   * step. Put it back on the curve so that never adds up.
   */
  private seat(arc: Arc, nx: number, ny: number): void {
    const { body } = this;
    const px = body.x - arc.x;
    const py = body.y - arc.y;
    if (px * nx + py * ny > 0) return;
    const over = Math.sqrt(px * px + py * py) - (arc.radius - RADIUS - arc.thick);
    if (over <= 0) return;
    body.x += nx * over;
    body.y += ny * over;
  }
}
