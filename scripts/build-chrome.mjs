import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist', 'chrome');
const ARTIFACTS_DIR = path.join(ROOT_DIR, 'web-ext-artifacts');

function copyDirClean(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirClean(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function buildChromeManifest(sourceManifest) {
  const chromeManifest = JSON.parse(JSON.stringify(sourceManifest));
  delete chromeManifest.browser_specific_settings;
  if (chromeManifest.data_collection_permissions) {
    delete chromeManifest.data_collection_permissions;
  }
  chromeManifest.background = {
    service_worker: 'src/background/service-worker.js',
  };
  return chromeManifest;
}

function createZip(sourceDir, zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  const pyZip = `
import os, sys, zipfile
src = sys.argv[1]
dst = sys.argv[2]
with zipfile.ZipFile(dst, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            full = os.path.join(root, f)
            rel = os.path.relpath(full, src).replace(os.sep, '/')
            zf.write(full, rel)
`.trim();
  execFileSync('python', ['-c', pyZip, sourceDir, zipPath], { stdio: 'inherit' });
}

function main() {
  const manifestPath = path.join(ROOT_DIR, 'manifest.json');
  const sourceManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const version = sourceManifest.version || '0.1.0';

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  copyDirClean(path.join(ROOT_DIR, 'src'), path.join(DIST_DIR, 'src'));
  copyDirClean(path.join(ROOT_DIR, 'assets'), path.join(DIST_DIR, 'assets'));

  const chromeManifest = buildChromeManifest(sourceManifest);
  fs.writeFileSync(
    path.join(DIST_DIR, 'manifest.json'),
    JSON.stringify(chromeManifest, null, 2) + '\n',
    'utf8'
  );

  const zipPath = path.join(ARTIFACTS_DIR, `deepyt-chrome-${version}.zip`);
  createZip(DIST_DIR, zipPath);

  console.log(`Chromium unpacked dir: ${DIST_DIR}`);
  console.log(`Chromium zip package:  ${zipPath}`);
}

main();
