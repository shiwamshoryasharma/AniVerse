import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function writeCargoNotices(root, env, manifest, crate, title, destination) {
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--offline', '--locked', '--filter-platform', 'wasm32-unknown-unknown', '--format-version', '1', '--manifest-path', manifest],
    { cwd: root, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }));
  const notices = [title + ' dependency notices\nCargo.lock pins the exact source versions. Build-time dependencies are included conservatively.\n'];
  for (const dependency of metadata.packages.filter(item => item.name !== crate)) {
    const directory = path.dirname(dependency.manifest_path);
    const licenses = readdirSync(directory).filter(name => /^(licen[cs]e|copying|copyright)/i.test(name) && !name.endsWith('.toml'));
    if (dependency.license_file && existsSync(path.resolve(directory, dependency.license_file))) licenses.push(dependency.license_file);
    const texts = [...new Set(licenses)].map(name => readFileSync(path.resolve(directory, name), 'utf8'));
    if (!texts.length) throw Error('Missing dependency license: ' + dependency.name);
    notices.push('\n=== ' + dependency.name + ' ' + dependency.version + ' · ' + dependency.license + ' ===\n' + texts.join('\n'));
  }
  writeFileSync(destination, notices.join('\n'));
}
