// BotArena entrypoint (Node 22, standard library only).
//
// The deliverable is the static app in game/: sealed-bid delivery-order
// duels between deterministic autonomous bots, replayable from a seed.
// This program hands it in: it copies game/ and screenshots/ beside this
// file into the output directory and writes dossier.json there with the
// vendored make.fun library, under the scorer's caps for this bounty.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve game/ with `node serve.ts` and open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Scorer caps: at most 4 screenshots of 256 KiB, at most 993 entries and
// 48 MiB under game/, no game path over 1000 bytes, dossier text capped.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyIntoOutput(name: string): void {
  const source = join(here, name);
  if (!existsSync(source)) throw new Error(`BotArena: ${name}/ is missing beside main.ts`);
  cpSync(source, join(out, name), { recursive: true });
}

if (!existsSync(join(here, 'game', 'index.html'))) {
  throw new Error('BotArena: game/index.html is missing, so there is no page to judge');
}
mkdirSync(out, { recursive: true });
copyIntoOutput('game');
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) copyIntoOutput('screenshots');

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('BotArena: game/, screenshots/ and dossier.json written to', out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`BotArena: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
