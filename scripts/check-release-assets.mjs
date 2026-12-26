import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { resolve, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function inventory(directory, base = directory, result = new Map()) {
  for (const name of readdirSync(directory).sort()) {
    const path = join(directory, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${path}`);
    if (stat.isDirectory()) inventory(path, base, result);
    else if (stat.isFile()) result.set(relative(base, path).split(sep).join('/'), digest(readFileSync(path)));
    else throw new Error(`Unsupported asset: ${path}`);
  }
  return result;
}

export function checkReleaseAssets(publicDir, manifest, distDir) {
  const actual = inventory(publicDir);
  const errors = [];
  const pending = [];
  const entries = manifest.assets;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Invalid asset manifest.');
  for (const [path, hash] of actual) {
    const entry = entries[path];
    if (!entry) { errors.push(`Unlisted asset: ${path}`); continue; }
    if (entry.sha256 !== hash) errors.push(`Changed asset: ${path}`);
    if (!['documented', 'pending'].includes(entry.status) || typeof entry.evidence !== 'string' || !entry.evidence.trim()) {
      errors.push(`Missing review status or evidence: ${path}`);
    } else if (entry.status === 'pending') pending.push(path);
  }
  for (const path of Object.keys(entries)) if (!actual.has(path)) errors.push(`Missing asset: ${path}`);
  if (distDir) {
    const built = inventory(distDir);
    for (const [path, hash] of actual) {
      if (built.get(path) !== hash) errors.push(`Missing or changed in build: ${path}`);
    }
  }
  return { errors, pending };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  for (const arg of args) if (!['--inventory-only', '--dist'].includes(arg)) throw new Error(`Unknown option: ${arg}`);
  const manifest = JSON.parse(readFileSync(join(root, 'docs/release-assets.json'), 'utf8'));
  const result = checkReleaseAssets(join(root, 'public'), manifest, args.has('--dist') ? join(root, 'dist') : undefined);
  for (const error of result.errors) console.error(error);
  for (const path of result.pending) console.error(`Permission review pending: ${path}`);
  if (result.errors.length || (!args.has('--inventory-only') && result.pending.length)) process.exitCode = 1;
  else console.log(`Asset inventory verified. ${result.pending.length} permission review(s) pending.`);
}
