// The server image copies the entry's own modules one by one (infra/vps/web/Dockerfile). A module missing there passes every
// build and stops the server at its start, so every file the entry loads has to be under a copied path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('server image: every file the entry loads is copied into it', () => {
  const copied = [...readFileSync(path.join(WEB, '../infra/vps/web/Dockerfile'), 'utf8')
    .matchAll(/^COPY --from=build --chown=node:node \/src\/((?:src|scripts)\/\S+) /gm)].map((m) => m[1]);
  const seen = new Set<string>();
  const missing: string[] = [];
  const walk = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!copied.some((c) => file === c || file.startsWith(`${c}/`))) missing.push(file);
    const code = readFileSync(path.join(WEB, file), 'utf8');
    // `import type` and `export type` are removed before Node loads the file
    for (const m of code.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)'|\bimport\(\s*'(\.[^']+)'\s*\)/gm)) {
      const next = path.posix.join(path.posix.dirname(file), m[1] ?? m[2] ?? '');
      if (existsSync(path.join(WEB, next))) walk(next);
      else missing.push(`${file} -> ${next}`);
    }
  };
  walk('scripts/vps-server.mjs');
  assert.ok(seen.size > 10, 'the walk followed the imports');
  assert.deepEqual(missing, []);
});
