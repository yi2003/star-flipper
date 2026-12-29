// Everything on the playfield, in one place: the renderer draws exactly what the ball bounces off.
// x runs right, y runs up the slope. One unit is about five centimetres.
import { type Arc, type Collider, type Flipper, RADIUS, type Segment, type Surface } from './physics.ts';

export const FIELD = { left: -3.4, right: 3.4, archY: 1.3, archRadius: 3.4 } as const;
/** Centre line of the wall between the field and the shooter lane, and of the curved rail that continues it. */
export const DIVIDER_X = 2.92;
export const DIVIDER_THICK = 0.04;
/** The rail ends 45 degrees up the arch; the gate closes the lane there. */
const HALF_ROOT = 0.7071067811865476;
export const GATE = {
  ax: DIVIDER_X * HALF_ROOT, ay: FIELD.archY + DIVIDER_X * HALF_ROOT,
  bx: FIELD.archRadius * HALF_ROOT, by: FIELD.archY + FIELD.archRadius * HALF_ROOT,
  /** Points into the field. */
  nx: -HALF_ROOT, ny: HALF_ROOT,
} as const;
/** Middle of the open field, left of the lane. Most of the table is the same on both sides of it. */
export const MIDDLE = (FIELD.left + DIVIDER_X) / 2;
export const HALF = DIVIDER_X - MIDDLE;
export const LANE_X = (DIVIDER_X + DIVIDER_THICK + FIELD.right) / 2;
export const LANE_FLOOR = -5.47;
/** The playfield dips under the apron here, and whatever rolls that far is lost. */
export const APRON_Y = -5.2;

/** Points are given as [distance from the middle, height]. */
type Point = readonly [number, number];
export const at = (side: number, [dx, y]: Point): { x: number; y: number } => ({ x: MIDDLE + side * dx, y });
export const SIDES = [-1, 1] as const;

export const PIVOT: Point = [1.66, -3.95];
/** Radians above the horizontal, at rest and when the button is pressed. */
export const SWING = { rest: -0.49, up: 0.5 } as const;

/** The wire between the outer lane, which drains, and the inner lane, which rolls onto the flipper. */
export const GUIDE: readonly Point[] = [[2.62, -2.25], [2.62, -3.31], [1.79, -3.75]];
export const WIRE = 0.035;
/** Corners of the slingshot: the first and the last are the ends of the side that kicks. */
export const SLING: readonly [Point, Point, Point] = [[2.03, -1.8], [2.03, -2.82], [1.42, -3.08]];
export const SLING_THICK = 0.07;
/** Rubber on the side walls that throws a falling ball back towards the middle. */
export const LEDGE: readonly [Point, Point] = [[3.14, -1.3], [2.93, -1.62]];

export const BUMPERS: readonly { x: number; y: number }[] = [
  { x: MIDDLE - 1.2, y: 1.6 }, { x: MIDDLE + 1.05, y: 1.7 }, { x: MIDDLE - 0.1, y: 0.45 },
];
export const BUMPER_RADIUS = 0.4;

/** Lanes at the top, between short walls. */
export const LANE_PITCH = 0.74;
export const TOP_LANES: readonly { x: number; y: number }[] = [-1, 0, 1].map((i) => ({ x: MIDDLE + i * LANE_PITCH, y: 2.98 }));
export const LANE_WALLS = { xs: [-1.5, -0.5, 0.5, 1.5].map((i) => MIDDLE + i * LANE_PITCH), low: 2.72, high: 3.28, thick: 0.05 } as const;

/** Three targets on each side wall, from the bottom up; the left ones come first. */
export const TARGET = { x: 3.07, half: 0.2, thick: 0.045 } as const;
const TARGET_Y = [-0.95, -0.47, 0.01];
export const BANK = TARGET_Y.length;
export const TARGETS: readonly { x: number; y: number; side: -1 | 1 }[] = SIDES.flatMap((side) =>
  TARGET_Y.map((y) => ({ x: MIDDLE + side * TARGET.x, y, side })));

/** Rubber on the arch that drops a shot into the top lanes; which one depends on the pull. */
export const STOP = { ax: -2.2, ay: 3.92, bx: -1.93, by: 3.79, thick: 0.09 } as const;

/** The loop: a lane up the left wall, round the arch. The spinner hangs across its entrance. */
export const LOOP = { x: MIDDLE - 2.44, low: 0.85, high: 2.0 } as const;
export const SPINNER = { left: FIELD.left, right: LOOP.x, y: 1.05 } as const;

/** The star hole, tucked under a sloping roof on the right wall. */
export const HOLE = { x: MIDDLE + 2.68, y: 1.18, radius: 0.24 } as const;
export const ROOF: readonly [Point, Point] = [[3.0, 2.2], [2.28, 1.82]];

/** Sensors in the inner and outer lanes. */
export const GUTTERS: readonly { x: number; y: number; outer: boolean }[] = SIDES.flatMap((side) => [
  { ...at(side, [2.89, -2.75]), outer: true }, { ...at(side, [2.34, -2.5]), outer: false },
]);

const wall = (
  a: { x: number; y: number }, b: { x: number; y: number }, bounce: number, surface: Surface = 'wall', thick = 0, extra: Partial<Segment> = {},
): Segment => ({ shape: 'segment', ax: a.x, ay: a.y, bx: b.x, by: b.y, bounce, surface, thick, id: -1, ...extra });
const arc = (radius: number, [mx, my, cosHalf]: readonly [number, number, number], bounce: number, surface: Surface, thick: number): Arc => ({
  shape: 'arc', x: 0, y: FIELD.archY, radius, mx, my, cosHalf, bounce, surface, thick, id: -1,
});
const p = (x: number, y: number) => ({ x, y });

const UPPER = [0, 1, 0] as const;
/** From 0 to 45 degrees. */
const LANE_BEND = [0.9238795325112867, 0.3826834323650898, 0.9238795325112867] as const;
/** Well below the apron, where the ball has long been taken away. */
const PIT = -8;

export interface Table {
  colliders: readonly Collider[];
  targets: readonly Collider[];
  gate: Collider;
  flippers: readonly [Flipper, Flipper];
}

/** A fresh set of parts, since targets fall and flippers turn. */
export function buildTable(): Table {
  const gate = wall(p(GATE.ax, GATE.ay), p(GATE.bx, GATE.by), 0.4, 'gate', 0.02);
  const targets = TARGETS.map(({ x, y }, id) => wall(p(x, y - TARGET.half), p(x, y + TARGET.half), 0.45, 'target', TARGET.thick, { id }));
  const flippers = SIDES.map((side): Flipper => ({ side, ...at(side, PIVOT), angle: SWING.rest, rate: 0 })) as [Flipper, Flipper];
  const colliders: Collider[] = [
    // The case and the lane.
    wall(p(FIELD.left, PIT), p(FIELD.left, FIELD.archY), 0.4),
    wall(p(FIELD.right, LANE_FLOOR), p(FIELD.right, FIELD.archY), 0.15, 'arch'),
    arc(FIELD.archRadius, UPPER, 0.15, 'arch', 0),
    arc(DIVIDER_X, LANE_BEND, 0.4, 'wall', DIVIDER_THICK),
    wall(p(DIVIDER_X, PIT), p(DIVIDER_X, FIELD.archY), 0.4, 'wall', DIVIDER_THICK),
    wall(p(DIVIDER_X, LANE_FLOOR), p(FIELD.right, LANE_FLOOR), 0.2, 'floor'),
    gate,
    ...targets,
    // The upper half.
    wall(p(STOP.ax, STOP.ay), p(STOP.bx, STOP.by), 0.5, 'post', STOP.thick),
    ...LANE_WALLS.xs.map((x) => wall(p(x, LANE_WALLS.low), p(x, LANE_WALLS.high), 0.45, 'post', LANE_WALLS.thick)),
    wall(p(LOOP.x, LOOP.low), p(LOOP.x, LOOP.high), 0.4, 'wire', WIRE),
    wall(at(1, ROOF[0]), at(1, ROOF[1]), 0.4, 'wire', WIRE),
    ...BUMPERS.map(({ x, y }, id): Collider => ({ shape: 'circle', x, y, thick: BUMPER_RADIUS, bounce: 0.8, surface: 'bumper', id, kick: 8 })),
    // The lower half, twice.
    ...SIDES.flatMap((side, id): Collider[] => [
      wall(at(side, GUIDE[0]), at(side, GUIDE[1]), 0.3, 'wire', WIRE),
      wall(at(side, GUIDE[1]), at(side, GUIDE[2]), 0.15, 'wire', WIRE),
      wall(at(side, SLING[0]), at(side, SLING[1]), 0.4, 'post', SLING_THICK),
      wall(at(side, SLING[1]), at(side, SLING[2]), 0.3, 'post', SLING_THICK),
      wall(at(side, SLING[2]), at(side, SLING[0]), 0.6, 'sling', SLING_THICK, { id, kick: 7.5 }),
      wall(at(side, LEDGE[0]), at(side, LEDGE[1]), 0.6, 'post', 0.05),
    ]),
  ];
  return { colliders, targets, gate, flippers };
}

/** Where the ball rests on the plunger. */
export const BALL_ON_PLUNGER = { x: LANE_X, y: LANE_FLOOR + RADIUS } as const;
