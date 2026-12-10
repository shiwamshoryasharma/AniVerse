import type { WebContents } from 'electron';
import path from 'node:path';
import { MirrorIngress } from '../../app/core/mirrorIngress';
import type { UpscaleSettings } from '../../app/shared/upscale';
import type { CastState } from '../../app/shared/types';
import type { CastService } from './castService';
import type { Sender4K } from './sender4k';
import type { PlayerCapture } from '../playerCapture';
import { vlcAddresses, type LanStream } from './lanStream';
type Destination = { deviceId: string; title: string } | { address: string };
interface Capture {
  id:string; guest:WebContents; ingress:MirrorIngress|null; lastChunk:number; watchdog:NodeJS.Timeout; release:()=>void;
  destination: Destination;
  ready?: Promise<{ id: string; url: string }>;
}
export class WebsiteMirror {
  private capture:Capture|null=null;
  private generation = 0;
  constructor(private cast:CastService,private sender:Sender4K,private captures:PlayerCapture,
    private guest:(id:number)=>WebContents,private notice:(message:string)=>void,
    private lan?: { server: LanStream; sender: Sender4K }) {}
  canCapture(wc:WebContents|null){return this.captures.canCapture(wc);}
  async prepare(webContentsId:number,deviceId:string,title:string,upscale:boolean,options:UpscaleSettings) {
    return this.begin(webContentsId, { deviceId, title }, upscale, options);
  }
  async prepareVlc(webContentsId: number, address: string, options: UpscaleSettings) {
    if (!this.lan || !vlcAddresses().some(adapter => adapter.address === address)) throw new Error('Choose a local IPv4 network adapter.');
    return this.begin(webContentsId, { address }, false, options);
  }
  private async begin(webContentsId: number, destination: Destination, upscale: boolean, options: UpscaleSettings) {
    this.guest(webContentsId);
    const generation = ++this.generation;
    if (this.capture) await this.stop(this.capture.id);
    if ('deviceId' in destination) await this.cast.stop();
    if (generation !== this.generation) throw new Error('Website mirroring was cancelled.');
    const target = this.guest(webContentsId);
    const {ticket:id}=this.captures.prepare(webContentsId,'mirror', 'address' in destination);
    const release=()=>{void this.stop(id);};
    const capture:Capture={id,guest:target,ingress:null,lastChunk:Date.now(),release,destination,watchdog:setInterval(()=>{
      if(this.capture?.id===id&&Date.now()-capture.lastChunk>30000){this.notice('Website mirroring stopped because capture frames stopped arriving.');void this.stop(id);}
    },2000)};
    capture.watchdog.unref();this.capture=capture;
    target.once('destroyed',release);target.once('did-navigate',release);
    const sender = 'address' in destination ? this.lan!.sender : this.sender;
    const input = sender.beginMirror(upscale, options, 'address' in destination);
    capture.ingress=new MirrorIngress(async bytes=>(await input).write(bytes));
    const ready = input.then(encoder => encoder.ready);
    const output = 'address' in destination
      ? capture.ready = ready.then(session => {
        if (this.capture !== capture) throw new Error('Website mirroring was cancelled.');
        return this.lan!.server.start(destination.address, { file: path.join(session.folder, 'stream.ts'), live: true }, id);
      })
      : this.cast.startMirror(destination.deviceId, destination.title, ready, options);
    void output.catch(error=>{
      if(this.capture===capture){this.notice((error as Error).message);void this.stop(id);}
    });
    return {ticket:id};
  }
  vlcGuest(ticket: string) {
    const capture = this.capture;
    if (capture?.id !== ticket || !capture.ready || !this.captures.active(ticket, 'mirror')) throw new Error('This VLC capture is no longer active.');
    return capture.guest.id;
  }
  waitForVlc(ticket: string) {
    const capture = this.capture;
    if (capture?.id !== ticket || !capture.ready) throw new Error('This VLC stream is no longer active.');
    return capture.ready;
  }
  stopVlc() {
    if (this.capture && 'address' in this.capture.destination) return this.stop(this.capture.id);
  }
  async push(id:string,sequence:number,bytes:Uint8Array) {
    const capture=this.capture;
    if(!capture||capture.id!==id||!this.captures.active(id,'mirror')||!capture.ingress)throw new Error('This player capture is not active.');
    capture.lastChunk=Date.now();await capture.ingress.push(sequence,bytes);
  }
  async stop(id?:string) {
    if (!id) this.generation++;
    const capture=this.capture;if(!capture||(id&&capture.id!==id))return;
    this.capture=null;clearInterval(capture.watchdog);capture.ingress?.close();this.captures.stop(capture.id);
    capture.guest.removeListener('destroyed',capture.release);capture.guest.removeListener('did-navigate',capture.release);
    if ('address' in capture.destination) {
      this.lan?.server.stop(capture.id);
      await this.lan?.sender.stop();
    } else await this.cast.stop();
  }
  onCastState(state:CastState){if(this.capture&&'deviceId' in this.capture.destination&&['idle','error','ended'].includes(state.status))void this.stop(this.capture.id);}
}
