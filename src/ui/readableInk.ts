/* Colours that mean something (a VLAN, a protocol, an OSI layer) are chosen to be told apart, not to be read. Where one is used for words,
   or behind white words, this returns the same hue dark enough to read. */
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const lum=(c:number[])=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
export const contrast=(a:string,b:string)=>{const x=lum(rgb(a)),y=lum(rgb(b));return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
const cache=new Map<string,string>();
/** the same colour for words on a dark panel: lightened until it reads */
export function readableOnDark(hex:string,on='#26313a',min=5):string{if(!/^#[0-9a-f]{6}$/i.test(hex))return hex;let v=hex;for(let f=0;contrast(v,on)<min&&f<1;f+=.04)v='#'+rgb(hex).map(c=>Math.round(c+(255-c)*f).toString(16).padStart(2,'0')).join('');return v;}
/** `hex` (#rrggbb), darkened until it reaches `min`:1 against a light `on`. The same value works as text on `on` and as a fill under white text. */
export function readableInk(hex:string,on='#ffffff',min=4.6):string{
 const k=hex+on+min;let v=cache.get(k);if(v)return v;
 if(!/^#[0-9a-f]{6}$/i.test(hex))return hex;
 v=hex;for(let f=1;contrast(v,on)<min&&f>0;f-=.03)v='#'+rgb(hex).map(c=>Math.round(c*f).toString(16).padStart(2,'0')).join('');
 cache.set(k,v);return v;
}
