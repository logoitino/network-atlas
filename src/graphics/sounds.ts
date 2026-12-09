/* v46 optional UI sounds (off by default; Settings ▸ "UI sounds"): seat click, link-up chime, error tick. Synthesised with
   WebAudio on demand — no audio assets, no context until the first sound after the user turned sounds on. */
const KEY='network-atlas-ui-sounds';
let ctx:AudioContext|null=null;
export const uiSoundsOn=():boolean=>{try{return localStorage.getItem(KEY)==='on';}catch{return false;}};
export function setUiSounds(on:boolean){try{localStorage.setItem(KEY,on?'on':'off');}catch{/* private mode */}if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:ui-sounds',{detail:on}));}
/** QA: the last sounds requested (played or not), newest last */
export const soundLog:string[]=[];
export type UiSound='seat'|'link'|'error';
export function uiSound(kind:UiSound){
 soundLog.push(kind);if(soundLog.length>20)soundLog.shift();
 if(!uiSoundsOn()||typeof window==='undefined')return;
 try{const AC=(window.AudioContext??(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext);if(!AC)return;ctx??=new AC();if(ctx.state==='suspended')void ctx.resume();
  const t=ctx.currentTime,out=ctx.createGain();out.gain.value=.16;out.connect(ctx.destination);
  const tone=(f:number,at:number,dur:number,type:OscillatorType='sine',peak=1)=>{const o=ctx!.createOscillator(),g=ctx!.createGain();o.type=type;o.frequency.setValueAtTime(f,t+at);g.gain.setValueAtTime(0,t+at);g.gain.linearRampToValueAtTime(peak,t+at+.004);g.gain.exponentialRampToValueAtTime(.0001,t+at+dur);o.connect(g);g.connect(out);o.start(t+at);o.stop(t+at+dur+.02);};
  if(kind==='seat'){/* short mechanical click: filtered noise transient + a high tick */const len=Math.floor(ctx.sampleRate*.025),buf=ctx.createBuffer(1,len,ctx.sampleRate),d=buf.getChannelData(0);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,6);
   const n=ctx.createBufferSource(),bp=ctx.createBiquadFilter();bp.type='bandpass';bp.frequency.value=3200;bp.Q.value=1.4;n.buffer=buf;n.connect(bp);bp.connect(out);n.start(t);tone(5200,.002,.03,'triangle',.35);}
  else if(kind==='link'){/* soft two-note chime (major third) */tone(1046.5,0,.22,'sine',.55);tone(1318.5,.09,.32,'sine',.5);}
  else{/* error tick: low, short, slightly buzzy */tone(220,0,.09,'square',.25);tone(196,.05,.09,'square',.2);}
 }catch{/* audio unavailable */}
}
