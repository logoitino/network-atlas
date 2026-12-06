/* IOS-style command parser: patterns compile into a keyword trie that gives unique-prefix
   abbreviation, `?` help, Tab completion and IOS caret errors for free. */
export type Val={tokens:number;value:string};
export type Arg={name:string;help:string;match:(toks:string[],i:number,raw:string,starts:number[])=>Val|null};
export type Handler<C>=(c:C,a:string[])=>unknown;
type Node<C>={kw:Map<string,Node<C>>;args:{arg:Arg;node:Node<C>}[];run?:Handler<C>;help?:string};
const node=<C,>():Node<C>=>({kw:new Map(),args:[]});

export class Grammar<C>{
 root:Node<C>=node();
 argTypes:Record<string,Arg>;helpText:Record<string,string>;
 constructor(argTypes:Record<string,Arg>,helpText:Record<string,string>){this.argTypes=argTypes;this.helpText=helpText;}
 add(pattern:string,run:Handler<C>,help?:string):this{
  let n=this.root;
  for(const t of pattern.trim().split(/\s+/)){
   if(t.startsWith('<')){
    const a=this.argTypes[t];if(!a)throw new Error('arg type '+t);
    let e=n.args.find(x=>x.arg===a);if(!e){e={arg:a,node:node()};n.args.push(e);}n=e.node;
   }else{let k=n.kw.get(t);if(!k){k=node();k.help=this.helpText[t];n.kw.set(t,k);}n=k;}
  }
  n.run=run;if(help)n.help=help;return this;
 }
 /** Parse a line. Ambiguous prefixes are resolved by trying each keyword (IOS: `show int` → interfaces). */
 parse(raw:string):ParseResult<C>{
  const toks:string[]=[],starts:number[]=[];
  for(const m of raw.matchAll(/\S+/g)){toks.push(m[0]);starts.push(m.index!);}
  const go=(n:Node<C>,i:number,args:string[]):ParseResult<C>=>{
   while(i<toks.length){
    const t=toks[i].toLowerCase();
    const exact=n.kw.get(t);
    const pref=exact?[[t,exact] as const]:[...n.kw].filter(([k])=>k.startsWith(t));
    if(pref.length===1){n=pref[0][1];i++;continue;}
    for(const {arg,node:nx} of n.args){const v=arg.match(toks,i,raw,starts);if(v){const r=go(nx,i+v.tokens,[...args,v.value]);if(r.kind==='ok'||pref.length===0)return r;}}
    if(pref.length>1){const chain=pref.every(([k])=>pref.every(([o])=>k.startsWith(o)||o.startsWith(k)));const oks=chain?pref.map(([,nx])=>go(nx,i+1,[...args])).filter(r=>r.kind==='ok'):[];if(oks.length>=1)return oks[oks.length-1];return {kind:'ambiguous',pos:starts[i],token:toks[i],choices:pref.map(p=>p[0])};}
    return {kind:'invalid',pos:starts[i],token:toks[i],depth:i};
   }
   if(!n.run)return {kind:'incomplete',pos:raw.length};
   return {kind:'ok',run:n.run,args};
  };
  return go(this.root,0,[]);
 }
 /** `?` help for a line ending in `?`. */
 help(raw:string,hide:(kw:string)=>boolean=()=>false):{lines:string[]}|{error:ParseResult<C>}{
  const body=raw.replace(/\?\s*$/,'');const partial=!/\s$/.test(body)&&body.length>0;
  const lead=partial?body.replace(/\S+$/,''):body;const word=partial?body.match(/\S+$/)![0].toLowerCase():'';
  const at=this.walk(lead);if('error' in at)return at;
  const n=at.node;
  if(partial){
   const ks=[...n.kw.keys()].filter(k=>k.startsWith(word)&&!hide(k));
   const as=n.args.filter(a=>a.arg.match([word],0,word,[0]));
   if(!ks.length&&!as.length)return {error:{kind:'invalid',pos:body.length-word.length,token:word,depth:0}};
   return {lines:[[...ks,...as.map(a=>a.arg.name)].join('  ')]};
  }
  const rows:[string,string][]=[...n.kw].filter(([k])=>!hide(k)).sort((a,b)=>a[0].localeCompare(b[0])).map(([k,v])=>[k,v.help??'']);
  for(const a of n.args)rows.push([a.arg.name,a.arg.help]);
  if(n.run)rows.push(['<cr>','<cr>']);
  const w=Math.max(12,...rows.map(r=>r[0].length))+2;
  return {lines:rows.map(([k,h])=>`  ${k.padEnd(w)}${h==='<cr>'?'':h}`)};
 }
 walk(raw:string):{node:Node<C>}|{error:ParseResult<C>}{
  const toks:string[]=[],starts:number[]=[];
  for(const m of raw.matchAll(/\S+/g)){toks.push(m[0]);starts.push(m.index!);}
  let n=this.root,i=0;
  while(i<toks.length){
   const t=toks[i].toLowerCase(),exact=n.kw.get(t),pref=exact?[[t,exact] as const]:[...n.kw].filter(([k])=>k.startsWith(t));
   if(pref.length===1){n=pref[0][1];i++;continue;}
   let took=false;for(const {arg,node:nx} of n.args){const v=arg.match(toks,i,raw,starts);if(v){i+=v.tokens;n=nx;took=true;break;}}
   if(took)continue;
   if(pref.length>1){const longest=pref.find(([k])=>pref.every(([o])=>k.startsWith(o)));if(longest){n=longest[1];i++;continue;}return {error:{kind:'ambiguous',pos:starts[i],token:toks[i],choices:pref.map(p=>p[0])}};}
   return {error:{kind:'invalid',pos:starts[i],token:toks[i],depth:i}};
  }
  return {node:n};
 }
 /** Rewrite unique keyword prefixes to their full keywords (`int fo1` → `interface Fo1`). */
 expand(raw:string):string{
  const toks=raw.trim().split(/\s+/).filter(Boolean),out:string[]=[];let n=this.root,i=0;
  while(i<toks.length){const t=toks[i].toLowerCase(),exact=n.kw.get(t),pref=exact?[[t,exact] as const]:[...n.kw].filter(([k])=>k.startsWith(t));
   if(pref.length===1){out.push(pref[0][0]);n=pref[0][1];i++;continue;}
   let took=false;for(const {arg,node:nx} of n.args){const v=arg.match(toks,i,toks.join(' '),[]);if(v){out.push(...toks.slice(i,i+v.tokens));i+=v.tokens;n=nx;took=true;break;}}
   if(!took){out.push(...toks.slice(i));break;}}
  return out.join(' ');
 }
 /** Tab: expand the last word to its unique keyword (or interface name via argComplete). */
 complete(raw:string,argComplete?:(arg:Arg,word:string)=>string|undefined):string{
  if(!raw.trim())return raw;
  const trailing=/\s$/.test(raw);if(trailing)return raw;
  const lead=raw.replace(/\S+$/,''),word=raw.match(/\S+$/)![0];
  const at=this.walk(lead);if('error' in at)return raw;
  const ks=[...at.node.kw.keys()].filter(k=>k.startsWith(word.toLowerCase()));
  if(ks.length===1)return lead+ks[0]+' ';
  if(ks.length>1){let c=ks[0];for(const k of ks)while(!k.startsWith(c))c=c.slice(0,-1);return c.length>word.length?lead+c:raw;}
  if(argComplete)for(const a of at.node.args){const v=argComplete(a.arg,word);if(v)return lead+v;}
  return raw;
 }
}
export type ParseResult<C>={kind:'ok';run:Handler<C>;args:string[]}|{kind:'invalid';pos:number;token:string;depth:number}|{kind:'ambiguous';pos:number;token:string;choices:string[]}|{kind:'incomplete';pos:number};

// ------------------------------------------------------------ common argument types
const one=(name:string,help:string,ok:(t:string)=>boolean):Arg=>({name,help,match:(t,i)=>ok(t[i])?{tokens:1,value:t[i]}:null});
const ipRe=/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const range=(lo:number,hi:number)=>(t:string)=>/^\d+$/.test(t)&&Number(t)>=lo&&Number(t)<=hi;
export const vlanListOk=(t:string)=>/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(t)&&t.split(/[,-]/).every(x=>Number(x)>=1&&Number(x)<=4094);
export const ARGS:Record<string,Arg>={
 '<A.B.C.D>':one('A.B.C.D','IP address',t=>ipRe.test(t)),
 '<MASK>':one('A.B.C.D','IP subnet mask',t=>ipRe.test(t)),
 '<WILD>':one('A.B.C.D','OSPF wild card bits',t=>ipRe.test(t)),
 '<CIDR>':one('A.B.C.D/LEN','IP prefix and length',t=>/^\d+\.\d+\.\d+\.\d+\/\d{1,2}$/.test(t)),
 '<VLAN>':one('<1-4094>','VLAN ID',range(1,4094)),
 '<VLIST>':one('WORD','VLAN IDs of the allowed VLANs when this port is in trunking mode',vlanListOk),
 '<PID>':one('<1-65535>','Process ID',range(1,65535)),
 '<AREA>':one('<0-4294967295>','OSPF area ID as a decimal value',t=>range(0,4294967295)(t)||ipRe.test(t)),
 '<N>':one('<1-2147483647>','Number',range(0,2147483647)),
 '<PRIO>':one('<0-61440>','bridge priority in increments of 4096',range(0,61440)),
 '<LINE0>':one('<0-16>','First Line number',range(0,16)),
 '<LINE1>':one('<1-16>','Last Line number',range(0,16)),
 '<WORD>':one('WORD','name',()=>true),
 '<HOST>':{name:'WORD',help:'Ping destination address or hostname',match:(t,i)=>{if(i>=t.length)return null;let j=i+1;while(j<t.length&&!/^(repeat|source|size|timeout|count|vrf)$/i.test(t[j]))j++;return {tokens:j-i,value:t.slice(i,j).join(' ')};}},
 '<LINE>':{name:'LINE',help:'text',match:(t,i,raw,starts)=>i<t.length?{tokens:t.length-i,value:raw.slice(starts[i]).trim()}:null},
 '<SLASH>':one('/nn','Network prefix length',t=>/^\/\d{1,2}$/.test(t)&&Number(t.slice(1))<=32),
 '<SPEED>':one('<10-400000>','Force speed (Mbps)',t=>['10','100','1000','2500','5000','10000','25000','40000','100000','auto'].includes(t)),
};
