// Measurements of the parts around the playfield. z = 0 is the playfield, z grows towards the player.
import { DIVIDER_X, FIELD, LANE_FLOOR } from '../sim/layout.ts';

export const CASE = { left: -3.95, right: 3.95, top: 6.55, bottom: -7.15, corner: 0.8, front: 0.62, back: -0.7 } as const;
export const LID_Z = 0.55;
export const CHANNEL = { left: DIVIDER_X + 0.04, right: FIELD.right, bottom: -6.7 } as const;
export const PLUNGER = { z: 0.2, travel: 0.62, tip: LANE_FLOOR, knobTop: -7.24, knobLength: 0.74, knobRadius: 0.44 } as const;
/** The flipper buttons, one in each lower corner: left, right. */
export const BUTTONS: readonly { x: number; y: number }[] = [{ x: -2.95, y: -6.18 }, { x: 2.2, y: -6.18 }];
export const BUTTON_RADIUS = 0.46;
export const DISPLAY = { y: 5.17, width: 5.0, height: 0.66 } as const;
export const BADGE = { y: 6.0, width: 5.3, height: 0.66 } as const;
export const LAMPS: readonly [number, number][] = [[-3.24, 4.72], [3.24, 4.72]];
