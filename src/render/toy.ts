// The solid parts of the table. Positions come from the same layout the ball bounces off.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry,
  DoubleSide, ExtrudeGeometry, Group, LatheGeometry, type Material, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, type Object3D, Path, PlaneGeometry, Shape, ShapeGeometry, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector2, Vector3,
} from 'three';
import {
  APRON_Y, at, BUMPER_RADIUS, BUMPERS, DIVIDER_THICK, DIVIDER_X, FIELD, GATE, GUIDE, HOLE, LANE_WALLS, LEDGE, LOOP, MIDDLE, PIVOT,
  ROOF, SIDES, SLING, SLING_THICK, SPINNER, STOP, TARGET, TARGETS, TOP_LANES, WIRE,
} from '../sim/layout.ts';
import { BAT } from '../sim/physics.ts';
import { INK } from './palette.ts';
import { BADGE, BUTTON_RADIUS, BUTTONS, CASE, CHANNEL, DISPLAY, LAMPS, LID_Z, PLUNGER } from './parts.ts';
import { backplate, badge, bumperCap, decals, glow, grain, lens, PLATE, pullMark, sheen, type Symbol, traceOpening } from './textures.ts';

export interface Lamp {
  bulb: MeshStandardMaterial;
  halo: MeshBasicMaterial;
}

export interface Toy {
  group: Group;
  /** Moves down by up to PLUNGER.travel. */
  plunger: Group;
  spring: Spring;
  gate: Object3D;
  /** In the order of the sides: left, right. */
  flippers: Object3D[];
  buttons: Object3D[];
  /** The rubber that the kicker pushes out, and the way it goes. */
  slings: { rubber: Object3D; x: number; y: number; plastic: MeshStandardMaterial }[];
  bumpers: { ring: Object3D; cap: MeshStandardMaterial; halo: MeshBasicMaterial }[];
  targets: Object3D[];
  spinner: Object3D;
  /** Lit inserts in the playfield. */
  inserts: { lanes: MeshStandardMaterial[]; targets: MeshStandardMaterial[]; multipliers: MeshStandardMaterial[]; hole: MeshStandardMaterial; again: MeshStandardMaterial };
  /** The bulb, and the halo that shines over the case around it. */
  lamps: Lamp[];
}

function plastic(colour: string, texture: ReturnType<typeof grain>, roughness = 0.55): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: colour, roughness, roughnessMap: texture, bumpMap: texture, bumpScale: 0.25, metalness: 0 });
}

const brass = new MeshStandardMaterial({ color: INK.brass, metalness: 1, roughness: 0.24 });
const chrome = new MeshStandardMaterial({ color: INK.chrome, metalness: 1, roughness: 0.16 });
const steel = new MeshStandardMaterial({ color: '#c3c9d2', metalness: 1, roughness: 0.3 });

function part(geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function rounded(width: number, height: number, radius: number): Shape {
  const shape = new Shape();
  const [w, h] = [width / 2, height / 2];
  shape.moveTo(-w + radius, -h);
  shape.lineTo(w - radius, -h);
  shape.absarc(w - radius, -h + radius, radius, -Math.PI / 2, 0, false);
  shape.lineTo(w, h - radius);
  shape.absarc(w - radius, h - radius, radius, 0, Math.PI / 2, false);
  shape.lineTo(-w + radius, h);
  shape.absarc(-w + radius, h - radius, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(-w, -h + radius);
  shape.absarc(-w + radius, -h + radius, radius, Math.PI, Math.PI * 1.5, false);
  return shape;
}

/** Extrudes to exactly `depth`, with the outline unchanged by the bevel. */
function block(shape: Shape, depth: number, bevel: number, curveSegments = 24): ExtrudeGeometry {
  return new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments,
  }).translate(0, 0, bevel);
}

/** A wall `thick` wide on either side of an arc. */
function band(radius: number, thick: number, from: number, to: number): Shape {
  const shape = new Shape();
  shape.absarc(0, 0, radius + thick, from, to, false);
  shape.absarc(0, 0, radius - thick, to, from, true);
  return shape;
}

/** The plunger's coil. Its wire keeps its thickness while the coils close up. */
export class Spring {
  readonly mesh: Mesh;
  private static readonly COILS = 7;
  private static readonly ALONG = 150;
  private static readonly AROUND = 7;
  private readonly position: BufferAttribute;
  private readonly normal: BufferAttribute;

  constructor() {
    const { ALONG, AROUND } = Spring;
    const count = (ALONG + 1) * AROUND;
    this.position = new BufferAttribute(new Float32Array(count * 3), 3);
    this.normal = new BufferAttribute(new Float32Array(count * 3), 3);
    const index: number[] = [];
    for (let i = 0; i < ALONG; i++) {
      for (let j = 0; j < AROUND; j++) {
        const [a, b] = [i * AROUND + j, i * AROUND + ((j + 1) % AROUND)];
        index.push(a, b, a + AROUND, b, b + AROUND, a + AROUND);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setIndex(index);
    this.mesh = part(geometry, new MeshStandardMaterial({ color: '#dfe4ea', metalness: 1, roughness: 0.2, side: DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  stretch(bottom: number, top: number, x: number, z: number): void {
    const { ALONG, AROUND, COILS } = Spring;
    const [radius, wire] = [0.165, 0.03];
    for (let i = 0; i <= ALONG; i++) {
      const share = i / ALONG;
      const angle = share * COILS * Math.PI * 2;
      const [outX, outZ] = [Math.cos(angle), Math.sin(angle)];
      const y = bottom + (top - bottom) * share;
      for (let j = 0; j < AROUND; j++) {
        const around = (j / AROUND) * Math.PI * 2;
        const [out, up] = [Math.cos(around), Math.sin(around)];
        const at = i * AROUND + j;
        this.normal.setXYZ(at, outX * out, up, outZ * out);
        this.position.setXYZ(at, x + outX * (radius + wire * out), y + up * wire, z + outZ * (radius + wire * out));
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

function screw(x: number, y: number, turn: number, plate: Material): Group {
  const group = new Group();
  const boss = part(new LatheGeometry([[0.13, 0.035], [0.2, 0.035], [0.235, 0.02], [0.25, 0]].map(([r, z]) => new Vector2(r, z)), 28), plate);
  const head = part(new CylinderGeometry(0.14, 0.15, 0.03, 24), steel, 0, 0.005);
  const slot = new MeshBasicMaterial({ color: '#1b1c20' });
  const across = part(new BoxGeometry(0.2, 0.012, 0.035), slot, 0, 0.018);
  const down = part(new BoxGeometry(0.035, 0.012, 0.2), slot, 0, 0.018);
  group.add(boss, head, across, down);
  group.rotation.set(Math.PI / 2, turn, 0, 'XYZ');
  group.position.set(x, y, CASE.front);
  return group;
}

/** A round bar lying on the playfield between two points. */
function bar(a: { x: number; y: number }, b: { x: number; y: number }, radius: number, z: number, material: Material): Mesh {
  const mesh = part(new CapsuleGeometry(radius, Math.hypot(b.x - a.x, b.y - a.y), 6, 14), material, (a.x + b.x) / 2, (a.y + b.y) / 2, z);
  mesh.rotation.z = Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
  return mesh;
}

/** An upright pin with a domed head. */
function pin(x: number, y: number, radius: number, height: number, material: Material): Mesh {
  const profile = [[radius, 0], [radius, height - radius * 0.6], [radius * 0.7, height - radius * 0.2], [0, height]];
  return part(new LatheGeometry(profile.map(([r, z]) => new Vector2(r, z)), 18).rotateX(Math.PI / 2), material, x, y, 0);
}

/** The outline of a flipper, pointing right from its pivot, drawn in by `inset`. */
function bat(inset: number): Shape {
  const [big, small] = [BAT.pivot - inset, BAT.tip - inset];
  const slope = Math.acos((big - small) / BAT.length);
  const shape = new Shape();
  shape.absarc(0, 0, big, slope, Math.PI * 2 - slope, false);
  shape.absarc(BAT.length, 0, small, -slope, slope, false);
  shape.closePath();
  return shape;
}

export function buildToy(display: Material, detail: number): Toy {
  const group = new Group();
  const texture = grain();
  const shell = plastic(INK.shell, texture);
  const cream = plastic(INK.cream, texture, 0.5);
  const mustard = new MeshPhysicalMaterial({ color: INK.mustard, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const rubber = new MeshStandardMaterial({ color: '#e8372c', roughness: 0.7 });
  const light = glow();

  // The case, one moulding with a hole for the playfield.
  const width = CASE.right - CASE.left;
  const height = CASE.top - CASE.bottom;
  const middle = (CASE.top + CASE.bottom) / 2;
  const outline = rounded(width, height, CASE.corner);
  const opening = new Path();
  traceOpening({
    moveTo: (x, y) => void opening.moveTo(x, y - middle),
    lineTo: (x, y) => void opening.lineTo(x, y - middle),
    arc: (x, y, r, from, to, clockwise) => void opening.absarc(x, y - middle, r, from, to, clockwise),
  });
  opening.closePath();
  outline.holes.push(opening);
  group.add(part(block(outline, CASE.front - CASE.back, 0.12, 48), shell, 0, middle, CASE.back));

  const plate = new Mesh(
    new PlaneGeometry(PLATE.right - PLATE.left, PLATE.top - PLATE.bottom),
    new MeshPhysicalMaterial({ map: backplate(detail), roughness: 0.62, specularIntensity: 0.4 }),
  );
  plate.position.set((PLATE.left + PLATE.right) / 2, (PLATE.top + PLATE.bottom) / 2, 0);
  plate.receiveShadow = true;
  group.add(plate);

  // Top bezel: name plate, counter window and the two lamps.
  const name = badge(BADGE.width, BADGE.height);
  group.add(part(block(rounded(BADGE.width + 0.12, BADGE.height + 0.12, 0.26), 0.09, 0.03), cream, 0, BADGE.y, CASE.front - 0.04));
  const face = new ShapeGeometry(rounded(BADGE.width, BADGE.height, 0.21), 16);
  unwrap(face, BADGE.width, BADGE.height);
  group.add(part(face, new MeshStandardMaterial({ map: name.map, bumpMap: name.bump, bumpScale: 6, roughness: 0.42 }), 0, BADGE.y, CASE.front + 0.053));
  const frame = rounded(DISPLAY.width + 0.26, DISPLAY.height + 0.24, 0.2);
  frame.holes.push(rounded(DISPLAY.width, DISPLAY.height, 0.08));
  group.add(part(block(frame, 0.13, 0.04), cream, 0, DISPLAY.y, CASE.front - 0.04));
  group.add(new Mesh(new PlaneGeometry(DISPLAY.width, DISPLAY.height), display).translateY(DISPLAY.y).translateZ(CASE.front + 0.012));
  const lamps = LAMPS.map(([x, y]) => {
    const collar = part(new LatheGeometry([[0.27, 0], [0.36, 0], [0.36, 0.07], [0.31, 0.1], [0.27, 0.07]].map(([r, z]) => new Vector2(r, z)), 36), chrome, x, y, CASE.front);
    collar.rotation.x = Math.PI / 2;
    const bulb = new MeshStandardMaterial({ color: '#ef7d14', emissive: '#ff9a1a', emissiveIntensity: 0.1, roughness: 0.18, toneMapped: false });
    const dome = part(new SphereGeometry(0.29, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), bulb, x, y, CASE.front + 0.02);
    dome.rotation.x = Math.PI / 2;
    dome.scale.y = 0.62;
    dome.castShadow = false;
    const halo = new MeshBasicMaterial({ map: light, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
    const shine = new Mesh(new PlaneGeometry(2.6, 2.6), halo);
    shine.position.set(x, y, CASE.front + 0.25);
    group.add(collar, dome, shine);
    return { bulb, halo };
  });
  [[-3.4, 6.0, 0.4], [3.4, 6.0, 1.1]].forEach(([x, y, turn]) => group.add(screw(x, y, turn, shell)));

  const area = { left: CASE.left + 0.4, right: CHANNEL.left, top: -5.35, bottom: CASE.bottom + 0.2 };
  const decal = new Mesh(
    new PlaneGeometry(area.right - area.left, area.top - area.bottom),
    new MeshStandardMaterial({ map: decals(area), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  decal.position.set((area.left + area.right) / 2, (area.top + area.bottom) / 2, CASE.front + 0.004);
  decal.receiveShadow = true;
  group.add(decal);

  // Walls: a polished strip round the arch, the divider and its bend.
  const strip = part(block(band(FIELD.archRadius + 0.01, 0.025, 0, Math.PI), 0.5, 0, 72), chrome, 0, FIELD.archY, 0);
  const bend = part(block(band(DIVIDER_X, DIVIDER_THICK, 0, Math.PI / 4), 0.44, 0.012, 32), cream, 0, FIELD.archY, 0);
  const divider = part(new BoxGeometry(DIVIDER_THICK * 2, FIELD.archY - APRON_Y, 0.44), cream, DIVIDER_X, (FIELD.archY + APRON_Y) / 2, 0.22);
  const tip = part(new CylinderGeometry(DIVIDER_THICK, DIVIDER_THICK, 0.44, 12).rotateX(Math.PI / 2), cream, GATE.ax, GATE.ay, 0.22);
  for (const [x, bottom] of [[FIELD.left - 0.005, APRON_Y], [FIELD.right + 0.005, CHANNEL.bottom]]) {
    group.add(part(new BoxGeometry(0.04, FIELD.archY - bottom, 0.5), chrome, x, (FIELD.archY + bottom) / 2, 0.25));
  }
  group.add(strip, bend, divider, tip);

  const gate = new Group();
  gate.position.set(GATE.bx, GATE.by, 0.22);
  const flap = Math.hypot(GATE.bx - GATE.ax, GATE.by - GATE.ay);
  gate.add(part(new BoxGeometry(flap - 0.03, 0.035, 0.36), brass, -flap / 2, 0));
  gate.add(part(new CylinderGeometry(0.045, 0.045, 0.42, 12).rotateX(Math.PI / 2), brass, -0.03, 0));
  gate.rotation.z = Math.PI / 4;
  group.add(gate);

  // The top lanes, the loop with its spinner, and the star hole under its roof.
  const post = part(block(rounded(LANE_WALLS.thick * 2, LANE_WALLS.high - LANE_WALLS.low + LANE_WALLS.thick * 2, LANE_WALLS.thick), 0.4, 0.01, 10), cream);
  for (const x of LANE_WALLS.xs) {
    const lane = post.clone();
    lane.position.set(x, (LANE_WALLS.low + LANE_WALLS.high) / 2, 0);
    group.add(lane);
  }
  const rail = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    group.add(bar(a, b, WIRE, 0.3, chrome), bar(a, b, WIRE, 0.14, chrome));
    for (const { x, y } of [a, b]) group.add(pin(x, y, WIRE + 0.006, 0.4, chrome));
  };
  group.add(bar({ x: STOP.ax, y: STOP.ay }, { x: STOP.bx, y: STOP.by }, STOP.thick, 0.2, rubber));
  rail({ x: LOOP.x, y: LOOP.low }, { x: LOOP.x, y: LOOP.high });
  rail(at(1, ROOF[0]), at(1, ROOF[1]));

  const spinner = new Group();
  spinner.position.set((SPINNER.left + SPINNER.right) / 2, SPINNER.y, 0.27);
  const span = SPINNER.right - SPINNER.left - 0.1;
  spinner.add(part(new BoxGeometry(span - 0.08, 0.035, 0.42), mustard));
  spinner.add(part(new BoxGeometry(span - 0.3, 0.045, 0.1), rubber));
  const axle = part(new CylinderGeometry(0.018, 0.018, span + 0.1, 8).rotateZ(Math.PI / 2), chrome, spinner.position.x, SPINNER.y, 0.27);
  group.add(spinner, axle);

  const pit = new Mesh(new CircleGeometry(HOLE.radius, 32), new MeshBasicMaterial({ color: '#07050d' }));
  pit.position.set(HOLE.x, HOLE.y, 0.006);
  group.add(pit, part(new TorusGeometry(HOLE.radius + 0.02, 0.03, 10, 40), chrome, HOLE.x, HOLE.y, 0.01));

  // Bumpers: a skirt, a metal ring that slams down, and a lit cap.
  const cap = bumperCap();
  const bumpers = BUMPERS.map(({ x, y }) => {
    group.add(part(new CylinderGeometry(BUMPER_RADIUS, BUMPER_RADIUS - 0.03, 0.07, 36).rotateX(Math.PI / 2), cream, x, y, 0.05));
    group.add(part(new CylinderGeometry(BUMPER_RADIUS - 0.12, BUMPER_RADIUS - 0.12, 0.36, 32).rotateX(Math.PI / 2), rubber, x, y, 0.2));
    const ring = part(new TorusGeometry(BUMPER_RADIUS - 0.02, 0.028, 10, 44), chrome, x, y, 0.27);
    const material = new MeshStandardMaterial({ map: cap, emissive: '#ffffff', emissiveMap: cap, emissiveIntensity: 0.12, roughness: 0.3 });
    const top = part(new CylinderGeometry(BUMPER_RADIUS - 0.02, BUMPER_RADIUS + 0.02, 0.07, 40).rotateX(Math.PI / 2), cream, x, y, 0.4);
    const print = new Mesh(new CircleGeometry(BUMPER_RADIUS - 0.04, 40), material);
    print.position.set(x, y, 0.438);
    const halo = new MeshBasicMaterial({ map: light, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
    const shine = new Mesh(new PlaneGeometry(2.2, 2.2), halo);
    shine.position.set(x, y, 0.46);
    group.add(ring, top, print, shine);
    return { ring, cap: material, halo };
  });

  // Targets: the ball knocks them down into the playfield.
  const targets = TARGETS.map(({ x, y, side }) => {
    const target = new Group();
    target.position.set(x, y, 0);
    target.add(part(new BoxGeometry(TARGET.thick * 2, TARGET.half * 2 + 0.05, 0.4), mustard, 0, 0, 0.2));
    target.add(part(new BoxGeometry(0.012, TARGET.half * 1.3, 0.12), rubber, -side * (TARGET.thick + 0.003), 0, 0.26));
    group.add(target);
    return target;
  });

  // The lower half: guides, slingshots, rubbers on the walls and the flippers.
  const slings = SIDES.map((side) => {
    const [top, corner, low] = SLING.map((point) => at(side, point));
    const guide = GUIDE.map((point) => at(side, point));
    rail(guide[0], guide[1]);
    rail(guide[1], guide[2]);
    group.add(bar(at(side, LEDGE[0]), at(side, LEDGE[1]), 0.05, 0.2, rubber));

    for (const { x, y } of [top, corner, low]) group.add(pin(x, y, SLING_THICK - 0.015, 0.37, cream));
    group.add(bar(top, corner, SLING_THICK * 0.8, 0.2, rubber), bar(corner, low, SLING_THICK * 0.8, 0.2, rubber));
    const band = bar(low, top, SLING_THICK * 0.8, 0.2, rubber);
    group.add(band);
    const shape = new Shape();
    shape.setFromPoints([top, corner, low].map(({ x, y }) => new Vector2(x, y)));
    const plate = new MeshStandardMaterial({ color: INK.aqua, emissive: '#5ff0e4', emissiveIntensity: 0, roughness: 0.25 });
    const cover = part(new ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.012, bevelSegments: 2 }), plate, 0, 0, 0.385);
    const centre = { x: (top.x + corner.x + low.x) / 3, y: (top.y + corner.y + low.y) / 3 };
    group.add(cover, pin(centre.x, centre.y, 0.05, 0.45, chrome));
    // Out over the kicking side.
    const length = Math.hypot(top.x - low.x, top.y - low.y);
    return { rubber: band, x: (-side * Math.abs(top.y - low.y)) / length, y: Math.abs(top.x - low.x) / length, plastic: plate };
  });

  const flippers = SIDES.map((side) => {
    const flipper = new Group();
    const { x, y } = at(side, PIVOT);
    flipper.position.set(x, y, 0);
    flipper.add(part(block(bat(0), 0.24, 0.02, 20), rubber, 0, 0, 0.09));
    flipper.add(part(block(bat(0.045), 0.36, 0.025, 20), cream, 0, 0, 0.05));
    flipper.add(part(new CylinderGeometry(0.07, 0.07, 0.03, 20).rotateX(Math.PI / 2), chrome, 0, 0, 0.42));
    group.add(flipper);
    return flipper;
  });

  // Flipper buttons in the lower corners of the case.
  const buttons = BUTTONS.map(({ x, y }) => {
    const bezel = part(new LatheGeometry([[BUTTON_RADIUS, 0], [BUTTON_RADIUS + 0.11, 0], [BUTTON_RADIUS + 0.1, 0.07], [BUTTON_RADIUS, 0.09]].map(([r, z]) => new Vector2(r, z)), 44), chrome, x, y, CASE.front);
    bezel.rotation.x = Math.PI / 2;
    const button = part(new LatheGeometry(
      [[0, 0.17], [BUTTON_RADIUS * 0.6, 0.165], [BUTTON_RADIUS - 0.09, 0.2], [BUTTON_RADIUS - 0.035, 0.17], [BUTTON_RADIUS - 0.02, 0]].map(([r, z]) => new Vector2(r, z)).reverse(), 44,
    ), mustard, x, y, CASE.front);
    button.rotation.x = Math.PI / 2;
    group.add(bezel, button);
    return button;
  });

  // Inserts, flush with the playfield.
  const insert = (symbol: Symbol, colour: string, x: number, y: number, size: number, wide = false, turn = 0) => {
    const map = lens(symbol, wide);
    const material = new MeshStandardMaterial({
      map, color: colour, emissive: colour, emissiveMap: map, emissiveIntensity: 0, roughness: 0.22, transparent: true, depthWrite: false, toneMapped: false,
    });
    const mesh = new Mesh(new PlaneGeometry(wide ? size * 3 : size, size), material);
    mesh.position.set(x, y, 0.004);
    mesh.rotation.z = turn;
    mesh.receiveShadow = true;
    group.add(mesh);
    return material;
  };
  const inserts = {
    lanes: TOP_LANES.map(({ x, y }) => insert('star', '#ffcf3a', x, y, 0.4)),
    targets: TARGETS.map(({ x, y, side }) => insert(side < 0 ? 'left' : 'right', '#ff8a2b', x - side * 0.31, y, 0.32)),
    multipliers: ['2X', '3X', '4X', '5X'].map((label, i) => insert(label, '#55e0d2', MIDDLE + (i - 1.5) * 0.5, -2.5, 0.4)),
    hole: insert('right', '#ffd21f', HOLE.x - 0.66, HOLE.y - 0.3, 0.42, false, 0.42),
    again: insert('SHOOT AGAIN', '#ff5470', MIDDLE, -2.92, 0.34, true),
  };

  // The plunger: tip, collar, rod and a knurled knob outside the case.
  const plunger = new Group();
  const laneX = (CHANNEL.left + CHANNEL.right) / 2;
  plunger.position.set(laneX, 0, PLUNGER.z);
  const rodTop = PLUNGER.tip - 0.05;
  plunger.add(part(new CylinderGeometry(0.13, 0.145, 0.09, 24), chrome, 0, PLUNGER.tip - 0.05));
  plunger.add(part(new CylinderGeometry(0.062, 0.062, rodTop - PLUNGER.knobTop, 14), chrome, 0, (rodTop + PLUNGER.knobTop) / 2));
  plunger.add(knob(mustard, chrome));
  // Two ledges hold the ball while the plunger draws back.
  for (const side of SIDES) group.add(part(new BoxGeometry(0.1, 0.05, 0.3), brass, laneX + side * 0.2, PLUNGER.tip + 0.043, 0.15));
  const collar = part(new CylinderGeometry(0.24, 0.27, 0.14, 28), chrome, laneX, CASE.bottom - 0.03, PLUNGER.z);
  const spring = new Spring();
  group.add(plunger, spring.mesh, collar);

  group.add(...lid());
  return { group, plunger, spring, gate, flippers, buttons, slings, bumpers, targets, spinner, inserts, lamps };
}

function knob(material: Material, metal: Material): Group {
  const group = new Group();
  const { knobTop, knobLength, knobRadius } = PLUNGER;
  // Knurling: a gear profile extruded along the rod.
  const profile = new Shape();
  const teeth = 30;
  for (let i = 0; i < teeth * 2; i++) {
    const angle = (i / (teeth * 2)) * Math.PI * 2;
    const reach = knobRadius - (i % 2 ? 0.035 : 0);
    if (i === 0) profile.moveTo(reach, 0);
    else profile.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  const grip = block(profile, knobLength * 0.62, 0.03).rotateX(Math.PI / 2);
  group.add(part(grip, material, 0, knobTop - 0.08));
  const flange = [[0, 0], [0.2, 0], [0.3, -0.03], [0.33, -0.09]];
  group.add(part(new LatheGeometry(flange.map(([r, y]) => new Vector2(r, y)).reverse(), 32), metal, 0, knobTop));
  // Two arrows printed on the side that faces the player: pull this way.
  const wrap = new CylinderGeometry(knobRadius + 0.004, knobRadius + 0.004, knobLength * 0.5, 16, 1, true, -0.55, 1.1);
  const arrows = new MeshStandardMaterial({ map: pullMark(), transparent: true, roughness: 0.4 });
  const mark = new Mesh(wrap, arrows);
  mark.position.y = knobTop - 0.08 - knobLength * 0.31;
  group.add(mark);
  const cap = [[0, -0.2], [0.24, -0.185], [0.38, -0.12], [knobRadius + 0.03, -0.04], [knobRadius + 0.03, 0.02], [0.3, 0.05]];
  group.add(part(new LatheGeometry(cap.map(([r, y]) => new Vector2(r, y)), 40), material, 0, knobTop - knobLength + 0.17));
  return group;
}

/** Clear cover: barely there, except for a reflection and a bright moulded edge. */
function lid(): Mesh[] {
  const shape = new Shape();
  traceOpening({
    moveTo: (x, y) => void shape.moveTo(x, y),
    lineTo: (x, y) => void shape.lineTo(x, y),
    arc: (x, y, r, from, to, clockwise) => void shape.absarc(x, y, r, from, to, clockwise),
  });
  shape.closePath();
  const geometry = new ShapeGeometry(shape, 48);
  // Black and additive: only what the acrylic reflects is drawn, so it never fogs the print underneath.
  const pane = new Mesh(geometry, new MeshPhysicalMaterial({
    color: '#000000', transparent: true, blending: AdditiveBlending, roughness: 0.05, specularIntensity: 0.35, depthWrite: false,
  }));
  const lit = geometry.clone();
  unwrap(lit, 7, 11.6, 0, -1);
  const light = new Mesh(lit, new MeshBasicMaterial({ map: sheen(), transparent: true, opacity: 0.11, blending: AdditiveBlending, depthWrite: false }));
  pane.position.z = LID_Z;
  light.position.z = LID_Z + 0.002;
  // Evenly spaced, so the curve through them does not swing out at the corners.
  const edge = shape.getSpacedPoints(420).slice(0, -1).map(({ x, y }) => new Vector3(x, y, 0));
  const bevel = new Mesh(
    new TubeGeometry(new CatmullRomCurve3(edge, true, 'chordal'), 840, 0.014, 5, true),
    new MeshBasicMaterial({ color: '#fff6e2', transparent: true, opacity: 0.32, depthWrite: false }),
  );
  bevel.position.z = LID_Z;
  pane.renderOrder = 5;
  light.renderOrder = 6;
  bevel.renderOrder = 6;
  return [pane, light, bevel];
}

/** Maps a flat shape's texture coordinates to its bounding rectangle. */
function unwrap(geometry: BufferGeometry, width: number, height: number, x = 0, y = 0): void {
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) - x) / width + 0.5, (position.getY(i) - y) / height + 0.5);
}
