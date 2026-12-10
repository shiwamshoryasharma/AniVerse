// Real owned-webview video/audio capture and embedded encoding. Receiver transport is controlled.
import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const cache=path.join(root,'test/cache/website-mirror');mkdirSync(cache,{recursive:true});
const run=mkdtempSync(path.join(cache,'run-'));mkdirSync(path.join(run,'temp'));
const require=createRequire(import.meta.url);
const vlcDir = process.env.E2E_VLC_DIR;
const runFile = promisify(execFile);
const video = path.join(run, 'fixture.mp4');
const ffmpeg = path.join(root, 'build/vendor/ffmpeg/ffmpeg.exe');
await runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', vlcDir ? '72' : '30',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart', video], { windowsHide: true });
await build({entryPoints:[path.join(root,'test/e2e/fixtures/mirror-main.ts')],bundle:true,platform:'node',format:'cjs',external:['electron'],outfile:path.join(run,'main.cjs'),logLevel:'warning'});
await build({entryPoints:[path.join(root,'frontend/src/lib/websiteMirror.ts')],bundle:true,platform:'browser',format:'iife',globalName:'Mirror',outfile:path.join(run,'renderer.js'),logLevel:'warning'});
writeFileSync(path.join(run,'preload.cjs'),"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('aniverse',{on:(name,listener)=>{const handler=(_,event,payload)=>{if(event===name)listener(payload)};ipcRenderer.on('aniverse:event',handler);return()=>ipcRenderer.removeListener('aniverse:event',handler)},invoke:async(m,i)=>{if(m.startsWith('fixture.'))return ipcRenderer.invoke('fixture',m,i);const r=await ipcRenderer.invoke('aniverse:rpc',m,i);if(!r.ok)throw new Error(r.error.message);return r.data;}});");
writeFileSync(path.join(run,'host.html'),'<!doctype html><html><body><button id="start">Cast fixture</button><webview partition="persist:src-mirror-fixture" src="https://mirror-fixture.test/player" style="width:960px;height:540px" webpreferences="backgroundThrottling=no"></webview><script src="./renderer.js"></script><script>window.fixtureErrors=[];document.querySelector("webview").addEventListener("dom-ready",()=>window.guestId=document.querySelector("webview").getWebContentsId());document.querySelector("#start").onclick=async()=>{try{const {ticket}=await window.aniverse.invoke("cast.mirrorPrepare",{webContentsId:window.guestId,deviceId:"fixture",title:"Website fixture",upscale:!!window.upscale});window.stopMirror=await Mirror.startWebsiteMirror(ticket,true,e=>fixtureErrors.push(e));}catch(e){fixtureErrors.push(String(e))}};</script></body></html>');
const app=await _electron.launch({executablePath:require('electron'),args:[path.join(run,'main.cjs'),...(process.env.E2E_STABLE_UI==='1'?['--disable-gpu-compositing']:[])],cwd:root,env:{...process.env,MIRROR_RUN:run,MIRROR_ROOT:root,MIRROR_TEST_VIDEO:video,TEMP:path.join(run,'temp'),TMP:path.join(run,'temp')},timeout:60000});
app.process().stdout.on('data',c=>process.stdout.write(c));app.process().stderr.on('data',c=>process.stderr.write(c));
const reports=[];
async function until(fn){const deadline=Date.now()+60000;while(Date.now()<deadline){if(await fn())return;await new Promise(r=>setTimeout(r,200));}throw new Error('Mirror state timed out');}
try{
 const page=await app.firstWindow();
 await page.waitForFunction(()=>window.guestId>0);
 // Capturing without the main process's single-use grant must fail.
 assert.equal(await page.evaluate(async()=>{try{await navigator.mediaDevices.getDisplayMedia({video:true});return false;}catch{return true;}}),true);
 reports.push({name:'Unarmed capture denied',passed:true});
 assert.equal(await page.evaluate(async()=>{try{await window.aniverse.invoke('cast.mirrorPrepare',{webContentsId:1,deviceId:'fixture',title:'Invalid owner',upscale:false});return false;}catch{return true;}}),true);
 reports.push({name:'Unowned view rejected by main process',passed:true});
 const guest=await app.evaluate(({webContents})=>webContents.getAllWebContents().find(w=>w.getType()==='webview').id);
 await app.evaluate(async({webContents},id)=>{await webContents.fromId(id).executeJavaScript("document.querySelector('video').play()",true);},guest);
 if (vlcDir) {
   const adapters = await page.evaluate(() => window.aniverse.invoke('vlc.adapters'));
   const address = adapters.find(adapter => /wi-fi|ethernet/i.test(adapter.name))?.address ?? adapters[0]?.address;
   assert.ok(address, 'A private LAN adapter is required to test VLC');
   await app.evaluate(async ({ webContents }, id) => {
     await webContents.fromId(id).executeJavaScript("document.querySelector('video').currentTime = 18", true);
   }, guest);
   await page.evaluate(adapter => {
     document.querySelector('#start').onclick = async () => {
       try {
         const { ticket } = await window.aniverse.invoke('vlc.prepare', { webContentsId: window.guestId, address: adapter });
         window.stopMirror = await Mirror.startWebsiteMirror(ticket, true, error => fixtureErrors.push(error), true);
         await window.aniverse.invoke('vlc.play', { ticket });
         window.vlc = await window.aniverse.invoke('vlc.ready', { ticket });
       } catch (error) { fixtureErrors.push(String(error)); }
     };
   }, address);
   await page.click('#start');
   await until(() => page.evaluate(() => {
     if (fixtureErrors.length) throw new Error(fixtureErrors[0]);
     return !!window.vlc;
   }));
   const stream = await page.evaluate(() => window.vlc);
   const position = () => app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript("document.querySelector('video').currentTime"), guest);
   assert.ok(await position() < 10, 'The source rewound from the initial 18-second position');
   const initialBytes = async () => {
     const response = await fetch(stream.url, { signal: AbortSignal.timeout(6000) });
     assert.match(response.headers.get('content-type') ?? '', /^video\/mp2t/);
     const reader = response.body.getReader();
     const first = await reader.read();
     await reader.cancel();
     return Buffer.from(first.value.buffer, first.value.byteOffset, 188 * 3);
   };
   const first = await initialBytes();
   await until(async () => await position() >= 16);
   assert.deepEqual(await initialBytes(), first, 'Late receivers get the same start of the episode');
   const unknown = new URL('unknown.mp4', stream.url);
   assert.equal((await fetch(unknown)).status, 404);
   const { stdout } = await runFile('python', [path.join(root, 'test/e2e/fixtures/vlc-decode.py'), vlcDir, stream.url, '30'],
     { windowsHide: true, timeout: 55000 });
   reports.push({ name: 'Installed VLC decodes 30 seconds from the beginning after joining late', passed: true, ...JSON.parse(stdout) });
   await app.evaluate(async ({ webContents }, id) => webContents.fromId(id).loadURL('https://mirror-fixture.test/next'), guest);
   await until(async () => !(await fetch(stream.url).then(response => response.ok, () => false)));
   reports.push({ name: 'Source navigation revokes VLC stream', passed: true });
 } else {
 for(const upscale of [false,true]){
  await page.evaluate(v=>window.upscale=v,upscale);
  await page.click('#start');
  await until(()=>page.evaluate(async()=>{const s=await window.aniverse.invoke('fixture.state');if(s.errors.length||fixtureErrors.length)throw new Error(JSON.stringify({s,fixtureErrors}));return !!s.loaded&&s.state.status==='playing';}));
  const state=await page.evaluate(()=>window.aniverse.invoke('fixture.state'));
  if(process.env.E2E_STABLE_UI==='1')assert.equal(state.compositing,'disabled_software');
  assert.ok(state.chunks>0);assert.equal(state.state.processing.live,true);
  assert.equal(await page.evaluate(async()=>{try{const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:true});stream.getTracks().forEach(t=>t.stop());return false;}catch{return true;}}),true);
  const segment=readdirSync(state.folder).filter(f=>/segment-\d+\.m4s$/.test(f)).sort()[0];
  const sample=path.join(run,'capture-'+upscale+'.mp4');
  writeFileSync(sample,Buffer.concat([readFileSync(path.join(state.folder,'init.mp4')),readFileSync(path.join(state.folder,segment))]));
  const tools=process.env.E2E_MEDIA_RESOURCES?path.join(process.env.E2E_MEDIA_RESOURCES,'ffmpeg'):path.join(root,'build/vendor/ffmpeg');
  const {stdout}=await promisify(execFile)(path.join(tools,'ffprobe.exe'),['-v','error','-show_streams','-of','json',sample],{windowsHide:true});
  const streams=JSON.parse(stdout).streams,video=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio');
  assert.equal(video.codec_name,upscale?'hevc':'h264');assert.equal(video.width,upscale?3840:1920);assert.equal(audio.codec_name,'aac');
  const audioVideoOffsetMs=Math.abs(Number(video.start_time)-Number(audio.start_time))*1000;
  assert.ok(Number.isFinite(audioVideoOffsetMs)&&audioVideoOffsetMs<=100,'Encoded audio/video presentation starts remain aligned');
  assert.ok((await fetch(state.loaded.contentId)).ok);
  reports.push({name:upscale?'Website capture encoded in 4K':'Website capture encoded in 1080p',passed:true,codec:video.codec_name,width:video.width,height:video.height,audio:audio.codec_name,audioVideoOffsetMs});
  if(upscale){
    await until(()=>Promise.resolve(readdirSync(state.folder).filter(name=>/segment-\d+\.m4s$/.test(name)).length>=8));
    const segments=readdirSync(state.folder).filter(name=>/segment-\d+\.m4s$/.test(name)).sort();
    const timing=[];
    for(const name of [segments[0],segments.at(-1)]){
      const sample=path.join(run,'timing-'+name+'.mp4');
      writeFileSync(sample,Buffer.concat([readFileSync(path.join(state.folder,'init.mp4')),readFileSync(path.join(state.folder,name))]));
      const {stdout}=await promisify(execFile)(path.join(tools,'ffprobe.exe'),['-v','error','-show_packets','-show_entries','packet=codec_type,pts_time,duration_time','-of','json',sample],{windowsHide:true,maxBuffer:2_000_000});
      const packets=JSON.parse(stdout).packets;
      const range=type=>{const values=packets.filter(p=>p.codec_type===type);return {start:Math.min(...values.map(p=>Number(p.pts_time))),end:Math.max(...values.map(p=>Number(p.pts_time)+Number(p.duration_time??0)))};};
      const video=range('video'),audio=range('audio');
      const startOffsetMs=Math.abs(video.start-audio.start)*1000,endOffsetMs=Math.abs(video.end-audio.end)*1000;
      assert.ok(startOffsetMs<=100&&endOffsetMs<=100,'Audio/video presentation timestamps stay aligned in complete HLS segments');
      timing.push({segment:name,video,audio,startOffsetMs,endOffsetMs});
    }
    assert.ok(timing.at(-1).video.end-timing[0].video.start>=14);
    reports.push({name:'Sustained 4K mirror audio/video timestamps stay aligned',passed:true,timing});
  }
  await page.evaluate(()=>window.stopMirror());
  await until(()=>page.evaluate(async()=>(await window.aniverse.invoke('fixture.state')).state.status==='idle'));
 }
 // A new episode destroys the capture grant and encoder.
 await page.evaluate(()=>{window.upscale=false;window.stopMirror=null;});await page.click('#start');
 await page.waitForFunction(()=>!!window.stopMirror);
 await app.evaluate(async({webContents},id)=>webContents.fromId(id).loadURL('https://mirror-fixture.test/next'),guest);
 await until(()=>page.evaluate(async()=>{const s=await window.aniverse.invoke('fixture.state');return s.state.status==='idle'&&!s.folder;}));
 reports.push({name:'Source navigation stops capture and encoder',passed:true});
 }
 console.log(JSON.stringify(reports,null,2));
}catch(error){
 console.error(await (await app.firstWindow()).evaluate(async()=>({state:await window.aniverse.invoke('fixture.state'),errors:window.fixtureErrors})));
 throw error;
}finally{
 await app.close();writeFileSync(path.join(root,'test/artifacts/release-'+JSON.parse(readFileSync(path.join(root,'package.json'),'utf8')).version+(vlcDir?'-vlc':'-mirror')+'.json'),JSON.stringify({reports,stableUI:process.env.E2E_STABLE_UI==='1',physicalReceiverTested:false},null,2)+'\n');
}
