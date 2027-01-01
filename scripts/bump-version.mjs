import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TAURI_CONF = path.join(ROOT, 'src-tauri', 'tauri.conf.json');

function parseSemver(version) {
  const m = String(version || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

function computeNextVersion(baseVersion, modeOrTarget) {
  const trimmed = String(modeOrTarget || 'patch').trim().replace(/^v/i, '');
  if (parseSemver(trimmed)) return trimmed;
  const parsed = parseSemver(baseVersion);
  if (!parsed) {
    throw new Error(`Invalid base semver version: "${baseVersion}"`);
  }
  switch (trimmed) {
    case 'major':
      return `${parsed.major + 1}.0.0`;
    case 'minor':
      return `${parsed.major}.${parsed.minor + 1}.0`;
    case 'patch':
      return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
    default:
      throw new Error(`Unsupported version bump argument "${modeOrTarget}". Use patch, minor, major, or X.Y.Z.`);
  }
}

function readCurrentVersion() {
  const cfg = JSON.parse(fs.readFileSync(TAURI_CONF, 'utf8'));
  return String(cfg.version || '').trim();
}

function updateJsonVersion(relPath, nextVersion) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return false;
  const raw = fs.readFileSync(fullPath, 'utf8');
  const next = raw.replace(
    /("version"\s*:\s*")\d+\.\d+\.\d+(")/,
    `$1${nextVersion}$2`,
  );
  if (next !== raw) {
    fs.writeFileSync(fullPath, next, 'utf8');
    return true;
  }
  return false;
}

function updateTextFile(relPath, replacer) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return false;
  const raw = fs.readFileSync(fullPath, 'utf8');
  const next = replacer(raw);
  if (next !== raw) {
    fs.writeFileSync(fullPath, next, 'utf8');
    return true;
  }
  return false;
}

function main() {
  const args = process.argv.slice(2);
  let targetArg = 'patch';
  let minVersion = null;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dry-run') {
      dryRun = true;
    } else if (a === '--min-base' && args[i + 1]) {
      minVersion = args[++i].replace(/^v/i, '');
    } else if (!a.startsWith('--')) {
      targetArg = a;
    }
  }

  const currentVersion = readCurrentVersion();
  const effectiveBase =
    minVersion && parseSemver(minVersion) && compareSemver(minVersion, currentVersion) > 0
      ? minVersion
      : currentVersion;

  const nextVersion = computeNextVersion(effectiveBase, targetArg);

  if (dryRun) {
    console.log(nextVersion);
    return;
  }

  const changed = [];

  if (updateJsonVersion('package.json', nextVersion)) {
    changed.push('package.json');
  }

  if (updateJsonVersion('src-tauri/tauri.conf.json', nextVersion)) {
    changed.push('src-tauri/tauri.conf.json');
  }

  if (
    updateTextFile('src-tauri/Cargo.toml', (raw) =>
      raw.replace(/(\[package\][\s\S]*?^version\s*=\s*")\d+\.\d+\.\d+(")/m, `$1${nextVersion}$2`),
    )
  ) {
    changed.push('src-tauri/Cargo.toml');
  }

  if (
    updateTextFile('src/store/updaterStore.ts', (raw) =>
      raw.replace(/(export const APP_VERSION\s*=\s*')\d+\.\d+\.\d+(';)/, `$1${nextVersion}$2`),
    )
  ) {
    changed.push('src/store/updaterStore.ts');
  }

  if (
    updateTextFile('src/store/brandingStore.ts', (raw) =>
      raw.replace(/(version:\s*')\d+\.\d+\.\d+(',)/, `$1${nextVersion}$2`),
    )
  ) {
    changed.push('src/store/brandingStore.ts');
  }

  if (updateJsonVersion('services/cloud-api/package.json', nextVersion)) {
    changed.push('services/cloud-api/package.json');
  }

  if (
    updateTextFile('services/cloud-api/src/modules/health/health.controller.ts', (raw) =>
      raw.replace(/(version:\s*')\d+\.\d+\.\d+(',)/, `$1${nextVersion}$2`),
    )
  ) {
    changed.push('services/cloud-api/src/modules/health/health.controller.ts');
  }

  if (
    updateTextFile('index.html', (raw) =>
      raw.replace(/v\d+\.\d+\.\d+/g, `v${nextVersion}`),
    )
  ) {
    changed.push('index.html');
  }

  if (
    updateTextFile('docs/HARDWARE_SETUP_GUIDE.md', (raw) =>
      raw.replace(/\(v\d+\.\d+\.\d+\)/g, `(v${nextVersion})`),
    )
  ) {
    changed.push('docs/HARDWARE_SETUP_GUIDE.md');
  }

  console.log(`Version updated: ${currentVersion} -> ${nextVersion}`);
  if (changed.length > 0) {
    console.log(`Modified files (${changed.length}): ${changed.join(', ')}`);
  }
}

main();
