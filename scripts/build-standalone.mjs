import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const buildDir = path.join(root, 'build');
const releaseDir = path.join(root, 'release');
const nodeBinary = process.execPath;
const exeName = 'MonochromeChessClub.exe';
const outputExe = path.join(releaseDir, exeName);
const blobPath = path.join(buildDir, 'sea-prep.blob');
const seaConfigPath = path.join(buildDir, 'sea-config.json');
const mainBundlePath = path.join(buildDir, 'sea-main.cjs');

fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(releaseDir, { recursive: true });

function listFiles(dir, base = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full, base));
    else {
      files.push({
        key: `dist/${path.relative(base, full).split(path.sep).join('/')}`,
        file: full,
      });
    }
  }
  return files;
}

const assets = Object.fromEntries(listFiles(distDir).map(({ key, file }) => [key, file]));
fs.writeFileSync(
  seaConfigPath,
  JSON.stringify(
    {
      main: mainBundlePath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets,
    },
    null,
    2,
  ),
);

const esbuildBin = path.join(root, 'node_modules', 'esbuild', 'bin', 'esbuild');
const postjectBin = path.join(root, 'node_modules', 'postject', 'dist', 'cli.js');

console.log('Bundling server...');
execFileSync(
  nodeBinary,
  [
    esbuildBin,
  [
      'server/index.js',
      '--bundle',
      '--platform=node',
      '--format=cjs',
      `--outfile=${mainBundlePath}`,
      '--external:node:sea',
      '--external:node:sqlite',
      '--log-level=warning',
    ],
  ].flat(),
  { cwd: root, stdio: 'inherit' },
);

console.log('Generating SEA blob...');
execFileSync(nodeBinary, ['--experimental-sea-config', seaConfigPath], {
  cwd: root,
  stdio: 'inherit',
});

console.log('Copying Node executable...');
fs.copyFileSync(nodeBinary, outputExe);

console.log('Injecting SEA blob...');
execFileSync(
  nodeBinary,
  [
    postjectBin,
    [
      outputExe,
      'NODE_SEA_BLOB',
      blobPath,
      '--sentinel-fuse',
      'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
      '--overwrite',
    ],
  ].flat(),
  { cwd: root, stdio: 'inherit' },
);

const sizeMb = (fs.statSync(outputExe).size / 1024 / 1024).toFixed(1);
console.log(`Created ${outputExe} (${sizeMb} MB)`);
