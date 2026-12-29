import {
  BackSide, BufferAttribute, Color, HemisphereLight, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster,
  Scene, SphereGeometry, SpotLight, type Texture, Vector2, Vector3, WebGLRenderer,
} from 'three';
import type { Game } from '../game.ts';
import { BUMPERS, GATE, LANE_X, MIDDLE } from '../sim/layout.ts';
import { type Machine, STEP } from '../sim/machine.ts';
import { RADIUS } from '../sim/physics.ts';
import { Display, type Reading } from './display.ts';
import { Pops } from './effects.ts';
import { CASE, CHANNEL, PLUNGER } from './parts.ts';
import { blob, DESK_SIZE, wood } from './textures.ts';
import { buildToy, type Toy } from './toy.ts';

/** How far the camera leans back towards the player from straight above. */
const LEAN = 0.29;
const FIELD_OF_VIEW = 23;
/** Share of the window the table may take up. */
const TALL = 0.86;
const WIDE = 0.95;
const TOUCH = matchMedia('(pointer: coarse)').matches;
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
/** Frame time that makes the picture drop to a lower resolution, in seconds. Phones may hold a steady 30 fps. */
const SLOW_FRAME = TOUCH ? 1 / 27 : 1 / 42;
const LOWEST_RESOLUTION = Math.max(0.75, Math.min(window.devicePixelRatio || 1, 2) / 2);
/** Playfield units the pointer travels to draw the plunger fully; more than the knob itself moves, for finer control. */
const DRAG_RANGE = 2;
/** Pixels at the bottom of the screen that are awkward to reach. */
const EDGE = 12;

/** A studio seen from the table: soft boxes above, `ground` below. */
function studio(generator: PMREMGenerator, ground: [string, number][], sky?: [number, string][]): Texture {
  const room = new Scene();
  const dome = new SphereGeometry(26, 32, 64);
  const { position } = dome.attributes;
  const tint = new Color('#58463a');
  const tints = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    // `sky` runs from straight up (1) to the horizon (0) and below.
    const height = position.getZ(i) / 26;
    const next = sky?.findIndex(([at]) => at <= height) ?? -1;
    if (sky && next > 0) {
      const [[high, above], [low, below]] = [sky[next - 1], sky[next]];
      tint.set(below).lerp(new Color(above), (height - low) / (high - low));
    } else if (sky) tint.set(sky[Math.max(0, next)][1]);
    tint.toArray(tints, i * 3);
  }
  dome.setAttribute('color', new BufferAttribute(tints, 3));
  room.add(new Mesh(dome, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const panel = (colour: string, power: number, w: number, h: number, at: [number, number, number]) => {
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(power) }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel('#fff3df', 9, 9, 6, [-9, 11, 13]);
  panel('#ffe0b0', 5, 3, 14, [16, 2, 9]);
  panel('#dfe9ff', 3, 16, 3, [2, -16, 9]);
  panel('#fff8ec', 5, 2.4, 9, [-17, -3, 7]);
  panel('#ffcf90', 1.6, 14, 8, [4, 17, 5]);
  ground.forEach(([colour, size], i) => {
    const mesh = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({ color: colour }));
    mesh.position.z = -6 + i * 0.1;
    room.add(mesh);
  });
  return generator.fromScene(room, 0.012).texture;
}

/** What makes a ball read as steel: soft light overhead, a dark band, then a bright line on the horizon. */
const STEEL_SKY: [number, string][] = [
  [1, '#aeb4bd'], [0.8, '#8d949f'], [0.6, '#2b2d33'], [0.25, '#15161a'], [0.1, '#e9e2d6'], [-0.05, '#fff4e0'], [-0.2, '#5a4030'], [-1, '#5a4030'],
];

/** The knob, or the half of the table that belongs to a flipper: 0 is left, 1 is right. */
export type Handle = 'plunger' | 0 | 1;

/** Everything about a frame that is not in the machine itself. */
export interface Scenery {
  reading: Reading;
  /** Extra draw of the plunger, for show. */
  beckon: number;
}

export class Stage {
  readonly pops: Pops;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 200);
  private readonly toy: Toy;
  private readonly display = new Display();
  private readonly ball: Mesh;
  private readonly shadow: Mesh;
  private readonly ray = new Raycaster();
  private readonly size = { width: 1, height: 1 };
  private resolution = Math.min(window.devicePixelRatio || 1, 2);
  private slowness = 0;
  private lampHeat = 0;
  private tiltHeat = 0;
  private jolt = { x: 0, speed: 0 };
  private flap = 0;
  private readonly bumperHeat = BUMPERS.map(() => 0);
  private readonly slingHeat = [0, 0];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;

    const generator = new PMREMGenerator(this.renderer);
    this.scene.background = new Color('#2a150a');
    this.scene.environment = studio(generator, [['#6b3f20', 40]]);
    this.scene.environmentIntensity = 0.62;
    // The ball mostly mirrors what is printed underneath it.
    const underfoot = studio(generator, [['#6b3f20', 40], ['#2c2170', 15], ['#d99a4a', 4]], STEEL_SKY);
    generator.dispose();

    const desk = new Mesh(new PlaneGeometry(DESK_SIZE, DESK_SIZE), new MeshStandardMaterial({ map: wood(), roughness: 0.52, envMapIntensity: 0.5 }));
    desk.position.z = CASE.back - 0.01;
    desk.receiveShadow = true;
    this.scene.add(desk);

    this.toy = buildToy(new MeshBasicMaterial({ map: this.display.texture, toneMapped: false }), TOUCH ? 150 : 200);
    this.scene.add(this.toy.group);
    this.pops = new Pops(this.toy.group);

    const steel = new MeshStandardMaterial({ color: '#f4f6f8', metalness: 1, roughness: 0.07, envMap: underfoot, envMapIntensity: 1.25 });
    this.ball = new Mesh(new SphereGeometry(RADIUS, 40, 28), steel);
    this.ball.castShadow = true;
    const soft = new MeshBasicMaterial({ map: blob(), transparent: true, opacity: 0.62, depthWrite: false });
    this.shadow = new Mesh(new PlaneGeometry(RADIUS * 3.1, RADIUS * 3.1), soft);
    this.toy.group.add(this.ball, this.shadow);
    // Resting shadow of the whole case on the desk.
    const pool = new Mesh(new PlaneGeometry(13, 20), new MeshBasicMaterial({ map: blob(), transparent: true, opacity: 0.6, depthWrite: false }));
    pool.position.set(0.3, -0.7, CASE.back);
    this.scene.add(pool);

    const key = new SpotLight('#ffe7c4', 1700, 70, 0.6, 0.9, 1.9);
    key.position.set(-7.5, 10, 21);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 12;
    key.shadow.camera.far = 40;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 2.4;
    this.scene.add(key, key.target, new HemisphereLight('#ffe9cc', '#6a4024', 0.45));
  }

  resize(width: number, height: number): void {
    this.size.width = width;
    this.size.height = height;
    this.renderer.setPixelRatio(this.resolution);
    this.renderer.setSize(width, height, false);
    const { camera } = this;
    camera.aspect = width / height;
    camera.clearViewOffset();
    const target = new Vector3(0, -0.7, 0);
    const direction = new Vector3(0, -Math.sin(LEAN), Math.cos(LEAN));
    let [near, far] = [12, 160];
    let bounds = this.bounds();
    for (let i = 0; i < 24; i++) {
      const distance = (near + far) / 2;
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      bounds = this.bounds();
      if (bounds.wide <= WIDE && (bounds.high - bounds.low) / 2 <= TALL) far = distance;
      else near = distance;
    }
    // A touch above the middle leaves room to pull.
    const shift = 0.02 - (bounds.high + bounds.low) / 2;
    camera.setViewOffset(width, height, 0, (shift * height) / 2, width, height);
  }

  private bounds(): { low: number; high: number; wide: number } {
    const points: Vector3[] = [new Vector3(LANE_X, PLUNGER.knobTop - PLUNGER.knobLength, PLUNGER.z + PLUNGER.knobRadius)];
    for (const x of [CASE.left, CASE.right]) {
      for (const y of [CASE.top, CASE.bottom]) for (const z of [CASE.front, CASE.back]) points.push(new Vector3(x, y, z));
    }
    const seen = points.map((point) => point.project(this.camera));
    return {
      low: Math.min(...seen.map(({ y }) => y)),
      high: Math.max(...seen.map(({ y }) => y)),
      wide: Math.max(...seen.map(({ x }) => Math.abs(x))),
    };
  }

  /** Where a point on the screen meets the front of the table. */
  private locate(clientX: number, clientY: number): { x: number; y: number } {
    this.ray.setFromCamera(new Vector2((clientX / this.size.width) * 2 - 1, 1 - (clientY / this.size.height) * 2), this.camera);
    const { origin, direction } = this.ray.ray;
    const reach = (CASE.front - origin.z) / direction.z;
    return { x: origin.x + direction.x * reach, y: origin.y + direction.y * reach };
  }

  /** What a press at a point on the screen works: the knob, or the flipper on that side. */
  handle(clientX: number, clientY: number): Handle {
    const { x, y } = this.locate(clientX, clientY);
    if (x > 2.7 && x < 5.5 && y < -5.2) return 'plunger';
    return x < MIDDLE ? 0 : 1;
  }

  /** How far a drag between two heights on the screen draws the plunger. Full power always fits above the bottom edge. */
  drawn(fromY: number, toY: number): number {
    const x = this.size.width / 2;
    const start = this.locate(x, fromY).y;
    const room = start - this.locate(x, this.size.height - EDGE).y;
    return (start - this.locate(x, toY).y) / Math.min(DRAG_RANGE, Math.max(PLUNGER.travel, room));
  }

  flash(): void {
    this.lampHeat = 1;
  }

  tilt(): void {
    this.tiltHeat = 1;
    this.shake(1);
  }

  /** Shoves the table sideways; it swings back on its rubber feet. */
  shake(direction: number): void {
    if (!CALM.matches) this.jolt.speed += direction * 5.5;
  }

  /** Lights a bumper or slingshot and throws out its ring or rubber. */
  kick(surface: 'bumper' | 'sling', id: number): void {
    (surface === 'bumper' ? this.bumperHeat : this.slingHeat)[id] = 1;
  }

  render(game: Game, blend: number, scenery: Scenery, now: number, elapsed: number): void {
    const { toy } = this;
    const { machine } = game;
    const pulled = machine.plunger + scenery.beckon;
    toy.plunger.position.y = -pulled * PLUNGER.travel;
    toy.spring.stretch(CHANNEL.bottom + 0.03, PLUNGER.tip - 0.13 - pulled * PLUNGER.travel, LANE_X, PLUNGER.z);
    this.place(machine, blend);
    this.animate(machine, now, Math.min(elapsed, 0.05));
    this.light(game, now);
    this.pops.update(elapsed);
    this.display.update(scenery.reading);
    this.renderer.render(this.scene, this.camera);
    this.adapt(elapsed);
  }

  private place({ ball, table }: Machine, blend: number): void {
    const { x, y, px, py, place } = ball;
    const [bx, by] = [px + (x - px) * blend, py + (y - py) * blend];
    this.ball.visible = this.shadow.visible = place !== 'away';
    this.ball.position.set(bx, by, place === 'hole' ? 0.02 : RADIUS);
    this.shadow.position.set(bx + 0.05, by - 0.06, 0.012);
    table.flippers.forEach(({ side, angle, rate }, i) => {
      const turned = angle - rate * STEP * (1 - blend);
      this.toy.flippers[i].rotation.z = side < 0 ? turned : Math.PI - turned;
    });
  }

  private animate(machine: Machine, now: number, elapsed: number): void {
    const { toy, jolt } = this;
    // The case on its feet, in small steps so the spring stays stable at low frame rates.
    for (let left = elapsed; left > 0; left -= 1 / 240) {
      const step = Math.min(left, 1 / 240);
      jolt.speed -= (900 * jolt.x + 16 * jolt.speed) * step;
      jolt.x += jolt.speed * step;
    }
    toy.group.position.x = jolt.x;
    toy.group.rotation.z = -jolt.x * 0.06;

    // The gate lifts as the ball pushes through, and falls shut behind it.
    let push = 0;
    const { place, x, y } = machine.ball;
    if (place === 'lane' || place === 'field') {
      const past = (x - GATE.ax) * GATE.nx + (y - GATE.ay) * GATE.ny;
      const along = (x - GATE.ax) * -GATE.ny + (y - GATE.ay) * GATE.nx;
      const inLane = Math.abs(along) < 0.6;
      if (inLane && (place === 'lane' ? past > -RADIUS && past < 0.7 : past > 0 && past < 0.55)) push = Math.min(1.25, (past + RADIUS) * 2.6);
    }
    this.flap = Math.max(push, this.flap * Math.exp(-elapsed * 9));
    toy.gate.rotation.z = Math.PI / 4 - this.flap;

    const follow = 1 - Math.exp(-elapsed * 28);
    toy.targets.forEach((target, i) => {
      target.position.z += ((machine.table.targets[i].off ? -0.41 : 0) - target.position.z) * follow;
    });
    toy.buttons.forEach((button, i) => {
      button.position.z += (CASE.front - (machine.pressed[i] ? 0.1 : 0) - button.position.z) * follow;
    });
    toy.spinner.rotation.x = machine.spinner * Math.PI;

    toy.bumpers.forEach(({ ring, cap, halo }, i) => {
      const heat = (this.bumperHeat[i] *= Math.exp(-elapsed * 9));
      ring.position.z = 0.3 - Math.min(1, heat * 1.5) * 0.16;
      cap.emissiveIntensity = 0.12 + heat * 0.9;
      halo.opacity = heat * 0.7;
    });
    toy.slings.forEach(({ rubber, x: outX, y: outY, plastic }, i) => {
      const heat = (this.slingHeat[i] *= Math.exp(-elapsed * 13));
      rubber.position.x += outX * heat * 0.09 - (rubber.userData.x ?? 0);
      rubber.position.y += outY * heat * 0.09 - (rubber.userData.y ?? 0);
      rubber.userData = { x: outX * heat * 0.09, y: outY * heat * 0.09 };
      plastic.emissiveIntensity = heat * 0.8;
    });

    this.lampHeat *= Math.exp(-elapsed * 1.5);
    this.tiltHeat = Math.max(0, this.tiltHeat - elapsed / 3);
    const blink = Math.sin(now * 22) > 0 ? 1 : 0.55;
    toy.lamps.forEach(({ bulb, halo }, i) => {
      const alarm = this.tiltHeat > 0 && Math.floor(now * 5) % 2 === i;
      const heat = Math.min(1, this.lampHeat * blink + (alarm ? 0.8 : 0));
      bulb.emissiveIntensity = 0.1 + heat * 0.9;
      halo.opacity = heat;
    });
  }

  /** The inserts show what the rules know; between games they run a slow show of their own. */
  private light(game: Game, now: number): void {
    const { inserts } = this.toy;
    const flash = Math.sin(now * 9) > 0;
    const power = !game.tilted;
    const set = (lamps: MeshStandardMaterial[], on: (i: number) => boolean) => lamps.forEach((lamp, i) => {
      lamp.emissiveIntensity = power && on(i) ? 0.95 : 0;
      lamp.color.set(lamp.emissive).multiplyScalar(power && on(i) ? 0.7 : 0.3);
    });
    const chase = (count: number) => (i: number) => Math.floor(now * 4) % count === i;
    set(inserts.lanes, game.over ? chase(3) : (i) => game.lanes[i]);
    set(inserts.targets, game.over ? (i) => chase(3)(i % 3) : (i) => game.machine.table.targets[i].off === true);
    set(inserts.multipliers, game.over ? chase(4) : (i) => game.multiplier === i + 2);
    set([inserts.hole], () => game.lit && flash);
    set([inserts.again], () => game.saving && (game.saver > 3 || game.saver === 0 || flash));
  }

  /** Trades resolution for frame rate when the device cannot keep up. */
  private adapt(elapsed: number): void {
    if (elapsed > 0.25) return;
    this.slowness = elapsed > SLOW_FRAME ? this.slowness + 1 : Math.max(0, this.slowness - 2);
    if (this.slowness < 45 || this.resolution <= LOWEST_RESOLUTION) return;
    this.slowness = 0;
    this.resolution = Math.max(LOWEST_RESOLUTION, this.resolution * 0.8);
    this.renderer.setPixelRatio(this.resolution);
    this.renderer.setSize(this.size.width, this.size.height, false);
  }
}

