import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Builds the game and serves the result on a free port. */
export async function serve() {
  await build({ root, logLevel: 'warn' });
  const server = await preview({ root, logLevel: 'warn', preview: { port: 4388, strictPort: false, open: false } });
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}
