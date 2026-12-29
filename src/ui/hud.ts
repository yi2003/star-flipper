// The few controls that are not part of the table: a mute button, a nudge button for touch, and a line of help.
const ICONS = {
  on: '<path d="M4 9v6h4l5 4V5L8 9z"/><path class="line" d="M16 9a4 4 0 0 1 0 6M18.6 6.4a8 8 0 0 1 0 11.2"/>',
  off: '<path d="M4 9v6h4l5 4V5L8 9z"/><path class="line" d="m16.5 9.5 5 5m0-5-5 5"/>',
  nudge: '<path class="line" d="M12 20V6M6 11l6-6 6 6"/>',
};
const icon = (name: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const HELP = {
  keys: '<b><kbd>Space</kbd> hold, let go</b> shoot<br><b><kbd>A</kbd> <kbd>←</kbd></b> left flipper<br><b><kbd>D</kbd> <kbd>→</kbd></b> right flipper<br><b><kbd>W</kbd> <kbd>↑</kbd></b> nudge<br><b><kbd>R</kbd></b> new game',
  touch: 'Pull the yellow knob to shoot. Tap left or right to flip.',
};

export class Hud {
  private readonly sound: HTMLButtonElement;
  private readonly help: HTMLElement;

  constructor(root: HTMLElement, actions: { mute: () => void; nudge: () => void }) {
    const button = (className: string, label: string, content: string) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = className;
      element.title = label;
      element.setAttribute('aria-label', label);
      element.innerHTML = content;
      root.append(element);
      return element;
    };
    this.sound = button('sound', 'Sound (M)', icon('on'));
    this.sound.addEventListener('click', actions.mute);
    const nudge = button('nudge', 'Nudge', icon('nudge'));
    nudge.addEventListener('pointerdown', actions.nudge);
    // A press of the Enter or Space key on the focused button arrives as a click without a pointer.
    nudge.addEventListener('click', (event) => event.detail === 0 && actions.nudge());
    this.help = document.createElement('p');
    this.help.className = 'help';
    this.help.innerHTML = `<span class="keys">${HELP.keys}</span><span class="touch">${HELP.touch}</span>`;
    root.append(this.help);
  }

  setSound(on: boolean): void {
    this.sound.innerHTML = icon(on ? 'on' : 'off');
    this.sound.setAttribute('aria-pressed', String(on));
  }

  /** On touch screens the help makes way for the game; next to the table it can stay. */
  setPlaying(playing: boolean): void {
    this.help.classList.toggle('playing', playing);
  }
}
