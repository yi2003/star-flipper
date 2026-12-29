// Smoke test in a real (headless, software-rendered) browser: npm run check:browser
// Screenshots land in screenshots/. Software rendering is far slower than any GPU, so the page runs on a
// clock that advances exactly 1/60 s per frame: timings below are the player's seconds, not this machine's.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { serve } from './serve.mjs';

const shots = fileURLToPath(new URL('../screenshots/', import.meta.url));
mkdirSync(shots, { recursive: true });
const server = await serve();
const browser = await launch();
let failures = 0;
/** `npm run check:browser -- demo` runs that part only: desktop, demo, phone or small-phone. */
const wants = (part) => process.argv.length < 3 || process.argv.includes(part);

function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
}

function instrument() {
  // The game takes its luck from the clock; here every run plays the same.
  Date.now = () => 87;
  const native = requestAnimationFrame;
  window.frameCosts = [];
  window.seconds = 0;
  // Frames wait while the script outside looks around or takes a picture.
  window.runUntil = 0.5;
  window.requestAnimationFrame = (callback) => {
    const tick = () => {
      if (window.seconds >= window.runUntil) return void setTimeout(() => native(tick), 20);
      window.seconds += 1 / 60;
      const start = performance.now();
      callback(1e5 + window.seconds * 1000);
      window.frameCosts.push(performance.now() - start);
    };
    return native(tick);
  };
  // Listen in on whatever reaches the speakers.
  window.contexts = 0;
  const Native = AudioContext;
  window.AudioContext = class extends Native {
    constructor(options) {
      super(options);
      window.contexts++;
      window.audio = this;
    }
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...rest) {
    if (target instanceof AudioDestinationNode) {
      const tap = (window.tap = new AnalyserNode(this.context, { fftSize: 32768 }));
      connect.call(this, tap);
    }
    return connect.call(this, target, ...rest);
  };
  window.loudness = () => {
    const samples = new Float32Array(window.tap.fftSize);
    window.tap.getFloatTimeDomainData(samples);
    return samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  };
}

async function open(name, options, path = '') {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(400_000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text());
  });
  page.on('request', (request) => {
    if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(server.url)) problems.push(`external: ${request.url()}`);
  });
  await page.addInitScript(instrument);
  await page.goto(server.url + path);
  const until = (condition, argument) => page.waitForFunction(condition, argument, { polling: 60 });
  await until(() => window.seconds >= window.runUntil);
  return {
    name,
    page,
    until,
    play: async (seconds) => {
      await page.evaluate((more) => void (window.runUntil = window.seconds + more), seconds);
      await until(() => window.seconds >= window.runUntil);
    },
    /** Lets the audio clock run on; it is separate from the page's virtual one. */
    listen: async (seconds) => {
      const end = (await page.evaluate(() => window.audio.currentTime)) + seconds;
      await until((time) => window.audio.currentTime >= time, end);
    },
    /** The help steps aside while the ball is on the field. */
    playing: () => page.evaluate(() => document.querySelector('.help').classList.contains('playing')),
    best: () => page.evaluate(() => Number(localStorage.getItem('star-flipper-87:best'))),
    shoot: (label) => page.screenshot({ path: `${shots}${label}.png` }),
    async close() {
      const costs = await page.evaluate(() => window.frameCosts.sort((a, b) => a - b));
      console.log(`     ${name}: ${costs.length} frames, script cost median ${costs[costs.length >> 1].toFixed(1)} ms, p95 ${costs[Math.floor(costs.length * 0.95)].toFixed(1)} ms`);
      check(problems.length === 0, `${name}: no errors, warnings or external requests ${problems.join(' | ')}`);
      await context.close();
    },
  };
}

async function checkLayout({ name, page }, buttons) {
  const faults = await page.evaluate((expected) => {
    const found = [];
    const canvas = document.querySelector('#view');
    const { width, height } = canvas.getBoundingClientRect();
    if (width !== innerWidth || height !== innerHeight) found.push('canvas does not fill the window');
    const { scrollWidth, scrollHeight } = document.documentElement;
    if (scrollWidth > innerWidth || scrollHeight > innerHeight) found.push('the page scrolls');
    if (getComputedStyle(canvas).touchAction !== 'none') found.push('the canvas lets the page pan');
    const visible = [...document.querySelectorAll('button')].filter((button) => button.offsetParent);
    if (visible.length !== expected) found.push(`${visible.length} buttons instead of ${expected}`);
    for (const button of visible) {
      const r = button.getBoundingClientRect();
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push(`${button.className} is cut off`);
    }
    return found;
  }, buttons);
  check(!faults.length, `${name}: fills the window, no scrollbars, ${buttons} button(s), nothing cut off ${faults.join(', ')}`);
}

const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PORTRAIT = { viewport: { width: 1080, height: 1350 } };

/** Holds both flippers up, one at a time and together, and compares pictures of them. */
async function checkFlippers({ name, page, play }, areas, hold, letGo) {
  const look = () => Promise.all(areas.map(async ([x, y, width, height]) =>
    (await page.screenshot({ clip: { x, y, width, height } })).toString('base64')));
  const rest = await look();
  const moved = async () => (await look()).map((picture, i) => picture !== rest[i]).join();
  for (const [sides, expected] of [[[0], 'true,false'], [[1], 'false,true'], [[0, 1], 'true,true']]) {
    await hold(sides);
    await play(0.4);
    const seen = await moved();
    check(seen === expected, `${name}: holding ${sides.map((side) => ['left', 'right'][side]).join(' and ')} raises just that (${seen})`);
    await letGo(sides);
    await play(0.6);
  }
  check((await moved()) === 'false,false', `${name}: the flippers fall back when let go`);
}

// Playing by hand ----------------------------------------------------------------------------------
if (wants('desktop')) {
  const desk = await open('desktop', DESKTOP);
  const { page, play } = desk;
  /** The counter is part of the 3D table, so it is compared as a picture. */
  const counter = async () => (await page.screenshot({ clip: { x: 556, y: 98, width: 50, height: 26 } })).toString('base64');
  await checkLayout(desk, 1);
  await desk.shoot('desktop');
  const untouched = await counter();
  check((await page.evaluate(() => window.contexts)) === 0, 'desktop: no audio before the first gesture');

  const keys = async (action, codes) => {
    for (const code of codes) await page.keyboard[action](code);
  };
  const areas = [[536, 488, 74, 50], [646, 488, 74, 50]];
  await checkFlippers(desk, areas, (sides) => keys('down', sides.map((i) => ['KeyA', 'KeyD'][i])), (sides) => keys('up', sides.map((i) => ['KeyA', 'KeyD'][i])));

  await page.keyboard.down('Space');
  await play(1);
  await page.keyboard.up('Space');
  await desk.until(() => window.audio?.state === 'running');
  await play(1);
  const heard = await page.evaluate(() => window.loudness());
  check(heard > 0.01 && heard < 1, `desktop: audio runs without clipping, peak ${heard.toFixed(2)}`);
  await play(3);
  await desk.shoot('desktop-play');
  await play(2);
  const first = await desk.best();
  check(first >= 50, `desktop: holding and releasing Space scores ${first}`);
  check((await counter()) !== untouched, 'desktop: the counter shows it');

  await page.keyboard.press('KeyR');
  await play(5);
  check((await counter()) === untouched, 'desktop: R starts a new game with 0 points');
  check((await desk.best()) >= first, 'desktop: the best score is kept');

  await page.mouse.move(803, 718);
  await page.mouse.down();
  await page.mouse.move(803, 765, { steps: 4 });
  await play(0.5);
  await desk.shoot('desktop-pull');
  await page.mouse.up();
  await play(1.6);
  check(await desk.playing(), 'desktop: dragging the knob shoots too');

  // The unit tests cover the tilt; this is for the picture, with a flipper button held in vain.
  for (let i = 0; i < 4; i++) await page.keyboard.press('KeyW');
  await page.keyboard.down('KeyA');
  await play(0.3);
  await desk.shoot('desktop-tilt');
  await page.keyboard.up('KeyA');

  await page.locator('.sound').click();
  // Let the analyser's window move past everything played before the mute.
  await desk.listen(2);
  const muted = await page.evaluate(() => window.loudness());
  check(muted < 0.001, `desktop: mute is silent, peak ${muted.toFixed(4)}`);
  await desk.close();
}

// The demo -----------------------------------------------------------------------------------------
if (wants('demo')) {
  const demo = await open('demo', PORTRAIT, '?demo=1');
  const state = () => demo.page.evaluate(() => window.__DEMO_STATE__);
  await checkLayout(demo, 0);
  // The jackpot falls at 14.6 s.
  await demo.play(14.3);
  await demo.shoot('portrait-jackpot');
  const { score, ball, over } = await state();
  check(score >= 10000 && ball === 1 && !over, `demo: ${score} points on the first ball after the jackpot`);
  await demo.close();
}

// Phones -------------------------------------------------------------------------------------------
const PHONES = [
  ['phone', 390, 844, [343, 712], [[100, 528, 66, 50], [202, 528, 66, 50]]],
  ['small-phone', 360, 640, [310, 572], [[96, 414, 58, 42], [188, 414, 58, 42]]],
];
for (const [name, width, height, knob, areas] of PHONES) {
  if (!wants(name)) continue;
  const phone = await open(name, { viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const { page, play } = phone;
  await checkLayout(phone, 2);
  await phone.shoot(name);
  const touch = await page.context().newCDPSession(page);
  const finger = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await checkFlippers(phone, areas, (sides) => finger('touchStart', ...sides.map((side) => [width * (side ? 0.7 : 0.2), height * 0.5])), () => finger('touchEnd'));
  await finger('touchStart', knob);
  for (let i = 1; i <= 5; i++) await finger('touchMove', [knob[0], knob[1] + i * 10]);
  await play(0.4);
  await finger('touchEnd');
  await play(1.3);
  check(await phone.playing(), `${name}: dragging the knob with a finger shoots the ball`);
  await page.locator('.nudge').tap();
  await play(1.2);
  await phone.shoot(`${name}-play`);
  await phone.close();
}

await browser.close();
await server.close();
console.log(failures ? `\n${failures} failed` : '\nAll browser checks passed');
process.exit(failures ? 1 : 0);
