// Everything printed on the table, plus wood and plastic grain, drawn on canvases at start-up.
import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import {
  APRON_Y, BUMPERS, DIVIDER_X, FIELD, GATE, HALF, HOLE, LANE_FLOOR, LANE_X, LOOP, MIDDLE, SIDES, TARGETS, TOP_LANES,
} from '../sim/layout.ts';
import { seeded } from '../sim/random.ts';
import { INK, SIGN } from './palette.ts';
import { BUTTONS, CHANNEL } from './parts.ts';

type Ink = CanvasRenderingContext2D;

export function canvas(width: number, height: number, paint: (ink: Ink) => void): HTMLCanvasElement {
  const element = document.createElement('canvas');
  element.width = Math.round(width);
  element.height = Math.round(height);
  paint(element.getContext('2d')!);
  return element;
}

export function printed(image: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(image);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The part of the playfield plane that the backplate covers. */
export const PLATE = { left: FIELD.left - 0.05, right: FIELD.right + 0.05, top: 4.75, bottom: CHANNEL.bottom - 0.05 } as const;

const TURN = Math.PI * 2;

function disc(ink: Ink, x: number, y: number, radius: number, colour: string): void {
  ink.fillStyle = colour;
  ink.beginPath();
  ink.arc(x, y, radius, 0, TURN);
  ink.fill();
}

function star(ink: Ink, x: number, y: number, size: number, colour: string, points = 4, waist = 0.28): void {
  ink.fillStyle = colour;
  ink.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const reach = i % 2 ? size * waist : size;
    const angle = (i / (points * 2)) * TURN + Math.PI / 2;
    ink.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  ink.fill();
}

/** Text in playfield units, where y points up. */
function lettering(ink: Ink, text: string, x: number, y: number, size: number, colour: string, outline?: string): void {
  ink.save();
  ink.translate(x, y);
  // Browsers round very small font sizes, so letters are drawn large and scaled down.
  ink.scale(size / 100, -size / 100);
  ink.font = `100px ${SIGN}`;
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  if (outline) {
    ink.lineJoin = 'round';
    ink.lineWidth = 26;
    ink.strokeStyle = outline;
    ink.strokeText(text, 0, 6);
  }
  ink.fillStyle = colour;
  ink.fillText(text, 0, 6);
  ink.restore();
}

function chevron(ink: Ink, x: number, y: number, half: number, rise: number, thick: number, colour: string): void {
  ink.fillStyle = colour;
  ink.beginPath();
  for (const [dx, dy] of [[-half, 0], [0, rise], [half, 0], [half, -thick], [0, rise - thick], [-half, -thick]]) ink.lineTo(x + dx, y + dy);
  ink.fill();
}

/** Traces the opening of the case. */
export function traceOpening(path: Pick<CanvasPath, 'moveTo' | 'lineTo' | 'arc'>): void {
  path.moveTo(FIELD.left, APRON_Y);
  path.lineTo(CHANNEL.left, APRON_Y);
  path.lineTo(CHANNEL.left, CHANNEL.bottom);
  path.lineTo(CHANNEL.right, CHANNEL.bottom);
  path.lineTo(FIELD.right, FIELD.archY);
  path.arc(0, FIELD.archY, FIELD.archRadius, 0, Math.PI, false);
}

/** The big star in the middle of the print. */
const STAR = { x: MIDDLE, y: -1.2 } as const;

/** The backplate: a comet across a night sky, with the values printed next to the parts that pay them. */
export function backplate(scale: number): Texture {
  const width = PLATE.right - PLATE.left;
  const height = PLATE.top - PLATE.bottom;
  const random = seeded(1987);

  return printed(canvas(width * scale, height * scale, (ink) => {
    ink.setTransform(scale, 0, 0, -scale, -PLATE.left * scale, PLATE.top * scale);
    ink.fillStyle = INK.night;
    ink.fillRect(PLATE.left, PLATE.bottom, width, height);

    // Rays, printed tone on tone.
    ink.save();
    ink.translate(STAR.x, STAR.y);
    for (let i = 0; i < 30; i++) {
      ink.rotate(TURN / 30);
      ink.fillStyle = INK.nightLight;
      ink.beginPath();
      ink.moveTo(0, 0);
      ink.lineTo(9, 0.47);
      ink.lineTo(9, -0.47);
      ink.fill();
    }
    ink.restore();

    for (let i = 0; i < 120; i++) {
      const x = FIELD.left + random() * 6.3;
      const y = -4.9 + random() * 9.4;
      if (random() < 0.24) star(ink, x, y, 0.06 + random() * 0.09, random() < 0.3 ? INK.mustard : INK.cream);
      else disc(ink, x, y, 0.012 + random() * 0.016, INK.cream);
    }

    // The comet's tail: bands that sweep up from the star, past the bumpers and out over the arch.
    const bands = [INK.aqua, INK.pink, INK.orange, INK.mustard, INK.cream];
    ink.lineWidth = 0.27;
    bands.forEach((colour, i) => {
      const off = (i - 2) * 0.26;
      ink.strokeStyle = colour;
      ink.beginPath();
      ink.moveTo(STAR.x + off * 0.75, STAR.y);
      ink.bezierCurveTo(STAR.x + 0.4 + off, 1.0, STAR.x + 1.9 + off * 0.9, 1.6 - off * 0.6, 3.6, 4.4 - off * 1.4);
      ink.stroke();
    });
    star(ink, STAR.x, STAR.y, 1.22, INK.nightDeep, 5, 0.5);
    star(ink, STAR.x, STAR.y, 1.08, INK.orange, 5, 0.5);
    star(ink, STAR.x, STAR.y, 0.92, INK.mustard, 5, 0.5);
    star(ink, STAR.x, STAR.y, 0.62, INK.cream, 5, 0.5);

    // Hills behind the flippers.
    for (const [rise, colour] of [[1.0, INK.rust], [0.78, INK.orange], [0.56, INK.mustard], [0.34, INK.nightDeep]] as const) {
      ink.fillStyle = colour;
      ink.beginPath();
      ink.ellipse(MIDDLE, APRON_Y - 0.1, 3.9, rise, 0, 0, Math.PI);
      ink.fill();
    }

    for (const { x, y } of BUMPERS) {
      star(ink, x, y, 0.78, INK.nightDeep, 18, 0.84);
      disc(ink, x, y, 0.56, INK.cream);
      disc(ink, x, y, 0.5, INK.red);
    }

    // Lanes at the top.
    for (const { x, y } of TOP_LANES) {
      ink.fillStyle = INK.nightDeep;
      ink.beginPath();
      ink.roundRect(x - 0.27, y - 0.36, 0.54, 0.72, 0.2);
      ink.fill();
    }

    // The loop and its spinner.
    const loop = (FIELD.left + LOOP.x) / 2;
    for (let i = 0; i < 5; i++) chevron(ink, loop, 0.62 + i * 0.32 + (i > 0 ? 0.24 : 0), 0.18, 0.15, 0.11, bands[i]);
    lettering(ink, 'SPIN', loop, 0.36, 0.2, INK.cream, INK.nightDeep);

    // The star hole.
    star(ink, HOLE.x, HOLE.y, 0.56, INK.mustard, 14, 0.76);
    disc(ink, HOLE.x, HOLE.y, 0.38, INK.nightDeep);

    for (const { x, y, side } of TARGETS) {
      ink.fillStyle = INK.nightDeep;
      ink.beginPath();
      ink.roundRect(x - 0.31 - side * 0.31, y - 0.21, 0.62, 0.42, 0.1);
      ink.fill();
    }
    for (const side of SIDES) {
      lettering(ink, '500', MIDDLE + side * 2.55, -1.36, 0.22, INK.cream, INK.nightDeep);
      // Down the outer lane and the inner lane.
      for (let i = 0; i < 3; i++) {
        chevron(ink, MIDDLE + side * 2.89, -2.95 - i * 0.26, 0.14, -0.13, -0.09, INK.red);
        chevron(ink, MIDDLE + side * 2.34, -2.66 - i * 0.24, 0.12, -0.11, -0.08, INK.aqua);
      }
      lettering(ink, '1000', MIDDLE + side * (HALF - 0.27), -2.62, 0.13, INK.cream, INK.nightDeep);
    }

    // The shooter lane, up to the gate.
    ink.fillStyle = INK.cream;
    ink.beginPath();
    ink.moveTo(DIVIDER_X, LANE_FLOOR);
    ink.lineTo(PLATE.right, LANE_FLOOR);
    ink.lineTo(PLATE.right, FIELD.archY);
    ink.arc(0, FIELD.archY, PLATE.right, 0, Math.PI / 4, false);
    ink.lineTo(GATE.ax, GATE.ay);
    ink.arc(0, FIELD.archY, DIVIDER_X, Math.PI / 4, 0, true);
    ink.fill();
    for (let i = 0; i < 13; i++) chevron(ink, LANE_X, LANE_FLOOR + 0.85 + i * 0.46, 0.15, 0.15, 0.12, [INK.red, INK.orange][i % 2]);
    for (let i = 0; i < 4; i++) {
      ink.save();
      ink.translate(0, FIELD.archY);
      ink.rotate(0.13 + i * 0.15);
      chevron(ink, LANE_X, 0, 0.15, 0.15, 0.12, [INK.orange, INK.red][i % 2]);
      ink.restore();
    }
    ink.fillStyle = '#23262b';
    ink.fillRect(CHANNEL.left - 0.05, PLATE.bottom, 0.7, LANE_FLOOR - PLATE.bottom);

    // Light does not reach into the corners of the well.
    ink.beginPath();
    traceOpening(ink);
    ink.closePath();
    ink.strokeStyle = 'rgba(8, 6, 20, 0.13)';
    for (const line of [0.1, 0.2, 0.32, 0.46]) {
      ink.lineWidth = line;
      ink.stroke();
    }

    // Paper grain.
    ink.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 9000; i++) {
      ink.fillStyle = random() < 0.5 ? 'rgba(255, 240, 205, 0.05)' : 'rgba(0, 0, 0, 0.06)';
      ink.fillRect(random() * width * scale, random() * height * scale, 2, 2);
    }
  }));
}

export type Symbol = 'star' | 'left' | 'right' | string;

/** A clear insert in the playfield: a coloured lens with a symbol or a word, lit from below through `colour`. */
export function lens(symbol: Symbol, wide = false): Texture {
  return printed(canvas(wide ? 384 : 128, 128, (ink) => {
    const { width } = ink.canvas;
    ink.fillStyle = '#fff';
    ink.beginPath();
    ink.roundRect(3, 3, width - 6, 122, 61);
    ink.fill();
    ink.strokeStyle = '#8d8d8d';
    ink.lineWidth = 7;
    ink.stroke();
    ink.translate(width / 2, 64);
    if (symbol === 'star') star(ink, 0, 2, 44, '#241a2c', 5, 0.46);
    else if (symbol === 'left' || symbol === 'right') {
      ink.rotate(symbol === 'left' ? Math.PI : 0);
      ink.fillStyle = '#241a2c';
      ink.beginPath();
      for (const [x, y] of [[42, 0], [-6, -38], [-6, -15], [-38, -15], [-38, 15], [-6, 15], [-6, 38]]) ink.lineTo(x, y);
      ink.fill();
    } else {
      ink.fillStyle = '#241a2c';
      ink.font = `${wide ? 42 : 58}px ${SIGN}`;
      ink.textAlign = 'center';
      ink.textBaseline = 'middle';
      ink.fillText(symbol, 0, 5);
    }
  }));
}

/** The printed top of a bumper. */
export function bumperCap(): Texture {
  return printed(canvas(256, 256, (ink) => {
    disc(ink, 128, 128, 128, INK.cream);
    disc(ink, 128, 128, 108, INK.red);
    ink.translate(128, 128);
    ink.scale(1, -1);
    star(ink, 0, 0, 92, INK.mustard, 5, 0.48);
    star(ink, 0, 0, 58, INK.cream, 5, 0.48);
  }));
}

/** Fine moulded grain: grey noise used both as roughness and as height. */
export function grain(): Texture {
  const random = seeded(4);
  const texture = new CanvasTexture(canvas(256, 256, (ink) => {
    const image = ink.createImageData(256, 256);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = image.data[i + 1] = image.data[i + 2] = 176 + random() * 79;
      image.data[i + 3] = 255;
    }
    ink.putImageData(image, 0, 0);
  }));
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

export const DESK_SIZE = 60;

/** Warm oiled boards. */
export function wood(): Texture {
  const random = seeded(12);
  const texture = printed(canvas(1024, 1024, (ink) => {
    const board = 256;
    for (let i = 0; i < 4; i++) {
      const tone = random() * 10;
      ink.save();
      ink.beginPath();
      ink.rect(0, i * board, 1024, board);
      ink.clip();
      ink.fillStyle = `hsl(${24 + random() * 4}, 47%, ${31 + tone * 0.5}%)`;
      ink.fillRect(0, i * board, 1024, board);
      // Whole waves across the width, so the texture repeats without a seam.
      const waves = 1 + Math.floor(random() * 2);
      const phase = random() * TURN;
      for (let line = 0; line < 74; line++) {
        const y = i * board + line * 3.6 + random() * 3;
        ink.strokeStyle = random() < 0.62 ? `rgba(48, 22, 8, ${0.05 + random() * 0.17})` : `rgba(255, 196, 128, ${0.03 + random() * 0.07})`;
        ink.lineWidth = 0.6 + random() * 2.2;
        ink.beginPath();
        for (let x = 0; x <= 1024; x += 32) {
          const angle = (x / 1024) * TURN * waves + phase;
          ink.lineTo(x, y + Math.sin(angle) * 7 + Math.sin(angle * 2 + 1) * 3);
        }
        ink.stroke();
      }
      ink.fillStyle = 'rgba(20, 8, 2, 0.6)';
      ink.fillRect(0, i * board, 1024, 2.5);
      ink.restore();
    }
  }));
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(DESK_SIZE / 15, DESK_SIZE / 15);
  return texture;
}

export interface Plate {
  map: Texture;
  bump: Texture;
}

/** The name on the top bezel: raised letters on a cream plate. */
export function badge(width: number, height: number): Plate {
  const scale = 300;
  const paint = (relief: boolean) => canvas(width * scale, height * scale, (ink) => {
    const [w, h] = [width * scale, height * scale];
    ink.fillStyle = relief ? '#404040' : INK.cream;
    ink.fillRect(0, 0, w, h);
    ink.strokeStyle = relief ? '#c0c0c0' : INK.orange;
    ink.lineWidth = 9;
    ink.beginPath();
    ink.roundRect(16, 16, w - 32, h - 32, h * 0.32);
    ink.stroke();
    ink.font = `${h * 0.6}px ${SIGN}`;
    ink.textAlign = 'left';
    ink.textBaseline = 'middle';
    const [name, year] = ['STAR FLIPPER ', '’87'];
    const total = ink.measureText(name + year).width;
    const fit = Math.min(1, (w - 110) / total);
    ink.translate(w / 2, h / 2 + h * 0.035);
    ink.scale(fit, 1);
    const middle = -total / 2;
    const at = middle + ink.measureText(name).width;
    ink.fillStyle = relief ? '#ffffff' : INK.night;
    ink.fillText(name, middle, 0);
    ink.fillStyle = relief ? '#ffffff' : INK.red;
    ink.fillText(year, at, 0);
    if (!relief) return;
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.filter = 'blur(2.5px)';
    ink.drawImage(ink.canvas, 0, 0);
    ink.filter = 'none';
  });
  const bump = new CanvasTexture(paint(true));
  bump.colorSpace = NoColorSpace;
  bump.anisotropy = 8;
  return { map: printed(paint(false)), bump };
}

/** Decals on the lower panel of the case; transparent where the plastic shows. Covers `area` in table units. */
export function decals(area: { left: number; right: number; top: number; bottom: number }): Texture {
  const scale = 170;
  const width = area.right - area.left;
  const height = area.top - area.bottom;
  return printed(canvas(width * scale, height * scale, (ink) => {
    ink.setTransform(scale, 0, 0, -scale, -area.left * scale, area.top * scale);
    // Instruction card between the buttons.
    const [left, right] = [BUTTONS[0].x + 0.72, BUTTONS[1].x - 0.72];
    const middle = (left + right) / 2;
    ink.fillStyle = INK.cream;
    ink.beginPath();
    ink.roundRect(left, -6.78, right - left, 1.2, 0.12);
    ink.fill();
    ink.strokeStyle = INK.orange;
    ink.lineWidth = 0.035;
    ink.beginPath();
    ink.roundRect(left + 0.07, -6.71, right - left - 0.14, 1.06, 0.08);
    ink.stroke();
    lettering(ink, '3 TARGETS LIGHT THE STAR', middle, -5.86, 0.17, INK.night);
    star(ink, middle - 1.02, -6.21, 0.21, INK.red, 5, 0.46);
    lettering(ink, '10 000', middle + 0.24, -6.21, 0.42, INK.red);
    lettering(ink, '3 LANES RAISE THE BONUS', middle, -6.54, 0.17, INK.night);
    // Tension marks: the further down, the harder the shot.
    for (let i = 0; i < 6; i++) {
      ink.fillStyle = i < 2 ? INK.cream : i < 4 ? INK.mustard : INK.orange;
      const length = 0.08 + i * 0.018;
      ink.fillRect(CHANNEL.left - 0.08 - length, -5.72 - i * 0.165, length, 0.06);
    }
  }));
}

/** Down arrows for the plunger's knob. */
export function pullMark(): Texture {
  return printed(canvas(128, 128, (ink) => {
    for (const y of [16, 62]) chevron(ink, 64, y, 44, 34, -20, INK.cream);
  }));
}

/** Soft round shadow. */
export function blob(): Texture {
  const texture = new CanvasTexture(canvas(128, 128, (ink) => {
    const fade = ink.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
    fade.addColorStop(0.45, 'rgba(0, 0, 0, 0.55)');
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ink.fillStyle = fade;
    ink.fillRect(0, 0, 128, 128);
  }));
  return texture;
}

/** Window light sliding diagonally over the clear lid. */
export function sheen(): Texture {
  return printed(canvas(512, 512, (ink) => {
    ink.fillStyle = '#000';
    ink.fillRect(0, 0, 512, 512);
    ink.translate(256, 256);
    ink.rotate(-0.62);
    for (const [y, height, light] of [[-150, 110, 0.5], [-22, 26, 0.32], [150, 60, 0.2]]) {
      const fade = ink.createLinearGradient(0, y - height / 2, 0, y + height / 2);
      fade.addColorStop(0, 'rgba(255, 244, 224, 0)');
      fade.addColorStop(0.18, `rgba(255, 244, 224, ${light})`);
      fade.addColorStop(0.75, `rgba(255, 244, 224, ${light * 0.55})`);
      fade.addColorStop(1, 'rgba(255, 244, 224, 0)');
      ink.fillStyle = fade;
      ink.fillRect(-420, y - height / 2, 840, height);
    }
  }));
}

/** A glow for lamps and score bursts. */
export function glow(): Texture {
  return printed(canvas(128, 128, (ink) => {
    const fade = ink.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, 'rgba(255, 236, 190, 1)');
    fade.addColorStop(0.25, 'rgba(255, 180, 80, 0.55)');
    fade.addColorStop(1, 'rgba(255, 120, 20, 0)');
    ink.fillStyle = fade;
    ink.fillRect(0, 0, 128, 128);
  }));
}

/** Words and numbers that float up from the playfield. */
export function pop(text: string, big: boolean): Texture {
  return printed(canvas(768, 224, (ink) => {
    ink.font = `140px ${SIGN}`;
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.lineJoin = 'round';
    ink.translate(384, 122);
    const fit = Math.min(1, 690 / ink.measureText(text).width);
    ink.scale(fit, fit);
    ink.lineWidth = 34;
    ink.strokeStyle = INK.nightDeep;
    ink.strokeText(text, 0, 0);
    ink.lineWidth = 16;
    ink.strokeStyle = big ? INK.red : INK.orange;
    ink.strokeText(text, 0, 0);
    ink.fillStyle = big ? '#ffe27a' : INK.cream;
    ink.fillText(text, 0, 0);
  }));
}
