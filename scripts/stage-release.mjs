import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReleaseAssets } from './check-release-assets.mjs';

/** Stage a build using only reviewed public files and generated build output. */
export function stageRelease(root, destination) {
  root = resolve(root);
  destination = resolve(destination);
  const source = join(root, 'dist');
  if (destination === root || destination.startsWith(root + sep + 'dist' + sep) || destination === source ||
      destination === join(root, 'public') || destination.startsWith(join(root, 'public') + sep)) {
    throw new Error('Release destination must be separate from build and public assets.');
  }
  if (existsSync(destination)) throw new Error('Release destination already exists. Choose a new directory.');
  const manifest = JSON.parse(readFileSync(join(root, 'docs/release-assets.json'), 'utf8'));
  const result = checkReleaseAssets(join(root, 'public'), manifest, source);
  if (result.errors.length) throw new Error(result.errors.join('\n'));
  const excluded = new Set(result.pending);
  mkdirSync(dirname(destination), { recursive: true });
  const temporary = mkdtempSync(join(dirname(destination), '.palmstrike-release-'));
  try {
    const copy = (directory, prefix = '') => {
      for (const name of readdirSync(directory).sort()) {
        const relative = prefix ? prefix + '/' + name : name;
        const path = join(directory, name);
        const stat = lstatSync(path);
        if (stat.isSymbolicLink()) throw new Error('Symbolic links are not allowed in builds.');
        if (stat.isDirectory()) { copy(path, relative); continue; }
        if (!stat.isFile()) throw new Error('Unsupported build entry.');
        if (excluded.has(relative)) continue;
        const reviewed = manifest.assets[relative]?.status === 'documented';
        const generated = relative.startsWith('assets/') || relative === 'index.html' || relative === 'camera-workbench.html';
        if (!reviewed && !generated) throw new Error('Unexpected build file: ' + relative);
        const target = join(temporary, relative);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(path, target);
      }
    };
    copy(source);
    writeFileSync(join(temporary, 'release-availability.json'), JSON.stringify({ excluded: [...excluded].sort() }) + '\n');
    // mkdtemp creates a private directory. Static hosts may run as another user.
    chmodSync(temporary, 0o755);
    renameSync(temporary, destination);
    return { excluded: excluded.size, destination };
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const result = stageRelease(root, process.argv[2] || join(root, 'release-dist'));
  console.log(`Staged release at ${result.destination}. Excluded ${result.excluded} pending asset(s).`);
}
