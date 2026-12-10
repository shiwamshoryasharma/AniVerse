import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {writeCargoNotices} from './cargo-notices.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function prepareSecurity(){
 const target=path.join(root,'test/cache/rust-security');
 const env={...process.env,CARGO_TARGET_DIR:target,CARGO_HOME:path.join(root,'test/cache/cargo'),CARGO_INCREMENTAL:'0',
   RUSTFLAGS:'-C link-arg=--max-memory=8388608 -C link-arg=-zstack-size=262144'};
 execFileSync('cargo',['build','--locked','--manifest-path',path.join(root,'native/security/Cargo.toml'),'--target','wasm32-unknown-unknown','--release'],{cwd:root,env,stdio:'inherit',windowsHide:true});
 const bytes=readFileSync(path.join(target,'wasm32-unknown-unknown/release/aniverse_security.wasm'));
 const output=path.join(root,'dist/electron');mkdirSync(output,{recursive:true});
 copyFileSync(path.join(target,'wasm32-unknown-unknown/release/aniverse_security.wasm'),path.join(output,'security.wasm'));
 writeCargoNotices(root,env,path.join(root,'native/security/Cargo.toml'),'aniverse-security','AniVerse embedded Rust policy',path.join(output,'security-LICENSES.txt'));
 writeFileSync(path.join(output,'security-manifest.json'),JSON.stringify({abi:1,sha256:createHash('sha256').update(bytes).digest('hex'),maxInputBytes:16384,maxMemoryBytes:8388608})+'\n');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))prepareSecurity();
