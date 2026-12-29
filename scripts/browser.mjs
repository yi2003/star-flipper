// Headless, software-rendered Chromium only: a visible or GPU-backed window can take the machine down.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/** Playwright's own build when it is installed, otherwise the newest one in its cache. */
function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  if (existsSync(chromium.executablePath())) return undefined;
  const cache = join(homedir(), '.cache/ms-playwright');
  const builds = existsSync(cache) ? readdirSync(cache) : [];
  const found = builds
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((name) => join(cache, name, 'chrome-headless-shell-linux64/chrome-headless-shell'))
    .find((path) => existsSync(path));
  if (!found) throw new Error('No headless Chromium found. Run: npx playwright-core install chromium-headless-shell');
  return found;
}

export function launch() {
  return chromium.launch({
    headless: true,
    executablePath: findChromium(),
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-accelerated-2d-canvas',
      // A null output: under software rendering, WSL's real one can stall and freeze every AudioContext clock.
      '--disable-audio-output',
      '--force-color-profile=srgb',
    ],
  });
}
