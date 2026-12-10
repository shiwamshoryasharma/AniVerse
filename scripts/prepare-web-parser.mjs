import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeCargoNotices } from './cargo-notices.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

export function prepareWebParser() {
  const target = path.join(root, 'test/cache/web-parser');
  const manifest = path.join(root, 'native/web-parser/Cargo.toml');
  const env = {
    ...process.env, CARGO_TARGET_DIR: target, CARGO_HOME: path.join(root, 'test/cache/cargo'),
    CARGO_INCREMENTAL: '0', RUSTFLAGS: '-C link-arg=--max-memory=67108864 -C link-arg=-zstack-size=524288',
  };
  execFileSync('cargo', ['build', '--locked', '--manifest-path', manifest, '--target', 'wasm32-unknown-unknown', '--release'],
    { cwd: root, env, stdio: 'inherit', windowsHide: true });
  const output = path.join(root, 'dist/electron');
  mkdirSync(output, { recursive: true });
  copyFileSync(path.join(target, 'wasm32-unknown-unknown/release/aniverse_web_parser.wasm'), path.join(output, 'web-parser.wasm'));
  writeCargoNotices(root, env, manifest, 'aniverse-web-parser', 'AniVerse Rust web parser', path.join(output, 'web-parser-LICENSES.txt'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) prepareWebParser();
