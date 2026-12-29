// The seven-segment counter in the bezel: score, best and ball number on one dark window.
import { type CanvasTexture } from 'three';
import { BALLS } from '../game.ts';
import { INK, SIGN } from './palette.ts';
import { DISPLAY } from './parts.ts';
import { canvas, printed } from './textures.ts';

export interface Reading {
  score: number;
  best: number;
  /** The ball being played. */
  ball: number;
  /** Shows TILT instead of the score. */
  tilted: boolean;
  /** Blinks the score off. */
  dark: boolean;
}

/** Lit segments per character, in the order top, upper right, lower right, bottom, lower left, upper left, middle. */
const SEGMENTS: Readonly<Record<string, string>> = {
  0: '1111110', 1: '0110000', 2: '1101101', 3: '1111001', 4: '0110011', 5: '1011011', 6: '1011111', 7: '1110000',
  8: '1111111', 9: '1111011', T: '0001111', I: '0110000', L: '0001110', ' ': '0000000',
};
const SCALE = 200;
const WIDTH = DISPLAY.width * SCALE;
const HEIGHT = DISPLAY.height * SCALE;
const DIGIT = { width: 38, height: 74, pitch: 51, thick: 9 };
const DIGITS_Y = 44;

export class Display {
  readonly texture: CanvasTexture;
  private readonly ink: CanvasRenderingContext2D;
  private shown = '';

  constructor() {
    const image = canvas(WIDTH, HEIGHT, () => {});
    this.ink = image.getContext('2d')!;
    this.texture = printed(image);
  }

  update(reading: Reading): void {
    const key = JSON.stringify(reading);
    if (key === this.shown) return;
    this.shown = key;
    const { ink } = this;
    ink.fillStyle = '#120606';
    ink.fillRect(0, 0, WIDTH, HEIGHT);
    const number = (value: number) => String(Math.min(999999, value)).padStart(6);
    const score = reading.tilted ? ' TILT ' : number(reading.score);
    this.group('SCORE', reading.dark ? '      ' : score, 34);
    this.group('BEST', number(reading.best), 392);
    this.group('BALL', `${reading.ball}/${BALLS}`, 794);
    this.texture.needsUpdate = true;
  }

  private group(label: string, text: string, x: number): void {
    const { ink } = this;
    ink.font = `22px ${SIGN}`;
    ink.textAlign = 'left';
    ink.textBaseline = 'middle';
    ink.fillStyle = INK.mustard;
    ink.fillText(label, x - 4, 23);
    [...text].forEach((character, i) => {
      const left = x + i * DIGIT.pitch;
      if (character === '/') this.slash(left);
      else this.digit(SEGMENTS[character], left);
    });
  }

  private digit(lit: string, x: number): void {
    const { width, height, thick } = DIGIT;
    const [top, middle, bottom] = [DIGITS_Y, DIGITS_Y + height / 2, DIGITS_Y + height];
    const right = x + width;
    const lines = [
      [x, top, right, top], [right, top, right, middle], [right, middle, right, bottom], [x, bottom, right, bottom],
      [x, middle, x, bottom], [x, top, x, middle], [x, middle, right, middle],
    ];
    // Unlit segments first, so none of them covers a lit one.
    for (const on of ['0', '1']) lines.forEach((line, i) => lit[i] === on && this.segment(line, thick, on === '1'));
  }

  private segment([ax, ay, bx, by]: number[], thick: number, lit: boolean): void {
    const { ink } = this;
    const length = Math.hypot(bx - ax, by - ay);
    const half = thick / 2;
    ink.save();
    ink.translate(ax, ay);
    // Real modules lean a little.
    ink.transform(1, 0, -0.07, 1, 0, 0);
    ink.rotate(Math.atan2(by - ay, bx - ax));
    ink.beginPath();
    for (const [px, py] of [[1.5, 0], [half + 1.5, -half], [length - half - 1.5, -half], [length - 1.5, 0], [length - half - 1.5, half], [half + 1.5, half]]) {
      ink.lineTo(px, py);
    }
    ink.closePath();
    ink.fillStyle = lit ? INK.led : '#34100c';
    if (lit) {
      ink.shadowColor = INK.led;
      ink.shadowBlur = 13;
    }
    ink.fill();
    ink.restore();
  }

  private slash(x: number): void {
    this.segment([x + DIGIT.width * 0.86, DIGITS_Y + 6, x + DIGIT.width * 0.14, DIGITS_Y + DIGIT.height - 6], DIGIT.thick, true);
  }
}
