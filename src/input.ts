import type { Handle } from './render/stage.ts';
import { STEP } from './sim/machine.ts';

/** Seconds of holding the key until the plunger is fully drawn. */
const KEY_PULL = 1.25;
const FLIPPER_KEYS: Record<string, 0 | 1> = { KeyA: 0, ArrowLeft: 0, ShiftLeft: 0, KeyD: 1, ArrowRight: 1, ShiftRight: 1 };

export interface InputActions {
  handle: (clientX: number, clientY: number) => Handle;
  drawn: (fromY: number, toY: number) => number;
  /** Whether there is a ball to shoot; otherwise the knob's corner works the right flipper too. */
  shooting: () => boolean;
  gesture: () => void;
  flip: (side: 0 | 1, down: boolean) => void;
  nudge: () => void;
  restart: () => void;
  mute: () => void;
}

/** Pointers and keyboard. Any number of fingers and keys can hold a flipper; it falls when the last one lets go. */
export class Input {
  /** Whether someone has hold of the plunger, and how far it is drawn. */
  holding = false;
  amount = 0;
  /** Set when the grip was lost rather than let go: the plunger eases back without a shot. */
  lost = false;
  private target = 0;
  private grabbedAt = 0;
  private pointer = -1;
  private key = '';
  /** What holds a flipper up: a key code or a pointer id. */
  private readonly fingers = new Map<string | number, 0 | 1>();
  private readonly flip: InputActions['flip'];

  constructor(canvas: HTMLElement, actions: InputActions) {
    this.flip = actions.flip;
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      const handle = actions.handle(event.clientX, event.clientY);
      if (handle !== 'plunger' || !actions.shooting()) return this.hold(event.pointerId, handle === 'plunger' ? 1 : handle);
      if (this.holding) return;
      this.pointer = event.pointerId;
      this.grabbedAt = event.clientY;
      this.grab();
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointer) this.target = Math.max(0, Math.min(1, actions.drawn(this.grabbedAt, event.clientY)));
      else if (event.pointerType === 'mouse') {
        canvas.style.cursor = actions.shooting() && actions.handle(event.clientX, event.clientY) === 'plunger' ? 'grab' : '';
      }
    });
    const letGo = (lost: boolean) => (event: PointerEvent) => {
      this.free(event.pointerId);
      if (event.pointerId !== this.pointer) return;
      this.pointer = -1;
      canvas.style.cursor = '';
      // The plunger trails the finger a little; a quick flick still counts in full.
      this.amount = this.target;
      this.drop(lost);
    };
    canvas.addEventListener('pointerup', letGo(false));
    canvas.addEventListener('pointercancel', letGo(true));
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    // Browsers accept different events as the gesture that may start sound.
    for (const type of ['pointerdown', 'pointerup', 'keydown'] as const) addEventListener(type, actions.gesture);

    addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === 'Space' || event.code === 'ArrowDown') {
        // A button that was reached with Tab keeps its own Space.
        if (event.code === 'Space' && document.activeElement?.matches('button:focus-visible')) return;
        event.preventDefault();
        if (event.repeat || this.holding) return;
        this.key = event.code;
        this.grab();
        return;
      }
      if (event.repeat) return;
      if (event.code in FLIPPER_KEYS) this.hold(event.code, FLIPPER_KEYS[event.code]);
      else if (event.code === 'KeyW' || event.code === 'ArrowUp') actions.nudge();
      else if (event.code === 'KeyR') actions.restart();
      else if (event.code === 'KeyM') actions.mute();
    });
    addEventListener('keyup', (event) => {
      this.free(event.code);
      if (event.code !== this.key) return;
      this.key = '';
      this.drop(false);
    });
    addEventListener('blur', () => {
      this.key = '';
      this.pointer = -1;
      if (this.holding) this.drop(true);
      for (const finger of [...this.fingers.keys()]) this.free(finger);
    });
  }

  /** Advances the pull by one machine step. */
  step(): void {
    if (!this.holding) return;
    if (this.key) this.amount = Math.min(1, this.amount + STEP / KEY_PULL);
    else this.amount += (this.target - this.amount) * 0.45;
  }

  private hold(finger: string | number, side: 0 | 1): void {
    this.fingers.set(finger, side);
    this.flip(side, true);
  }

  private free(finger: string | number): void {
    const side = this.fingers.get(finger);
    if (side === undefined) return;
    this.fingers.delete(finger);
    if (![...this.fingers.values()].includes(side)) this.flip(side, false);
  }

  private grab(): void {
    this.holding = true;
    this.lost = false;
    this.amount = this.target = 0;
  }

  private drop(lost: boolean): void {
    this.holding = false;
    this.lost = lost;
  }
}
