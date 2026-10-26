// Portable, explicit integration coverage; no indexers, providers or database writes.
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const manifest = JSON.parse(readFileSync(new URL('./test-suites.json', import.meta.url), 'utf8'));
const [group, ...options] = process.argv.slice(2);
if (!['dg01', 'scientificSafety'].includes(group) || options.some(value => value !== '--complete')) {
  throw new Error('Usage: node scripts/ci/run-tests.mjs dg01 [--complete] | scientificSafety');
}
const paths = manifest[group];
const missing = paths.filter(path => !existsSync(path));
if (missing.length) {
  const approved = [...manifest.bootstrapMissing].sort();
  const runtimePaths = ['src', 'public', 'server', 'backend', 'package.json', 'package-lock.json',
    'vite.config.js', 'tsconfig.json', 'tailwind.config.js', 'postcss.config.js', 'index.html'];
  const unchanged = spawnSync('git', ['diff', '--quiet', manifest.baseline, 'HEAD', '--', ...runtimePaths]);
  const noLocalChanges = spawnSync('git', ['diff', '--quiet', 'HEAD', '--', ...runtimePaths]);
  if (group !== 'dg01' || options.includes('--complete') ||
      JSON.stringify([...missing].sort()) !== JSON.stringify(approved) ||
      unchanged.status !== 0 || noLocalChanges.status !== 0) {
    throw new Error('Required regression files missing; bootstrap is allowed only for the exact unchanged pre-DG-01 runtime: ' + missing.join(', '));
  }
  console.log('BOOTSTRAP: candidate still has the exact pre-DG-01 runtime; executing its 13 existing suites.');
  console.log('Not available in this baseline (covered by the separate pinned accepted-DG-01 job):\n' + missing.join('\n'));
} else {
  console.log('Complete ' + group + ' suite: ' + paths.length + ' files on the checked-out candidate.');
}
const selected = paths.filter(path => !missing.includes(path));
const sha = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' });
if (sha.status !== 0) throw new Error('Cannot establish tested source identity');
console.log('Test source SHA: ' + sha.stdout.trim());
console.log(selected.join('\n'));
const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run',
  '--maxWorkers=2', '--no-file-parallelism', ...selected], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
