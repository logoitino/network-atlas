/* Tolerant XML reader + deterministic serializer for Packet Tracer XML (plain, already-decoded XML only).
   Written from the public prose description of the document shape; no third-party implementation was consulted.
   Uses DOMParser when the browser provides one; otherwise (and as the canonical path) a small forgiving parser:
   unknown entities are kept literally, unclosed elements are closed at the end, mismatched end tags close back to the
   nearest open match, CDATA / comments / processing instructions / DOCTYPE are handled. */
export type XNode={name:string;attrs:Record<string,string>;children:XNode[];text:string};

const ENT:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
const decode=(s:string)=>s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e:string)=>{if(e[0]==='#'){const n=e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):parseInt(e.slice(1),10);return Number.isFinite(n)&&n>0&&n<0x110000?String.fromCodePoint(n):m;}return ENT[e.toLowerCase()]??m;});
const el=(name:string,attrs:Record<string,string>={}):XNode=>({name,attrs,children:[],text:''});

/** Parse XML text into a tree. Never throws on malformed input; returns a synthetic #document root. */
export function parseXml(src:string):XNode{
 const root=el('#document'),stack:XNode[]=[root];let i=0;const s=src.replace(/^\uFEFF/,'');
 const top=()=>stack[stack.length-1];
 while(i<s.length){
  const lt=s.indexOf('<',i);
  if(lt<0){top().text+=decode(s.slice(i));break;}
  if(lt>i)top().text+=decode(s.slice(i,lt));
  if(s.startsWith('<!--',lt)){const e=s.indexOf('-->',lt+4);i=e<0?s.length:e+3;continue;}
  if(s.startsWith('<![CDATA[',lt)){const e=s.indexOf(']]>',lt+9);top().text+=s.slice(lt+9,e<0?s.length:e);i=e<0?s.length:e+3;continue;}
  if(s.startsWith('<?',lt)){const e=s.indexOf('?>',lt+2);i=e<0?s.length:e+2;continue;}
  if(s.startsWith('<!',lt)){let depth=0,j=lt+2;for(;j<s.length;j++){if(s[j]==='[')depth++;else if(s[j]===']')depth--;else if(s[j]==='>'&&depth<=0)break;}i=j+1;continue;}
  if(s[lt+1]==='/'){const e=s.indexOf('>',lt);const name=s.slice(lt+2,e<0?s.length:e).trim();i=e<0?s.length:e+1;
   const k=stack.map(x=>x.name).lastIndexOf(name);if(k>0)stack.length=k;continue;}
  // start tag: scan to the closing '>' outside quotes
  let j=lt+1,q='';for(;j<s.length;j++){const c=s[j];if(q){if(c===q)q='';}else if(c==='"'||c==="'")q=c;else if(c==='>')break;}
  const body=s.slice(lt+1,j),selfClose=/\/\s*$/.test(body),inner=body.replace(/\/\s*$/,'');
  const m=inner.match(/^\s*([^\s/>]+)/);i=j+1;if(!m){top().text+='<';i=lt+1;continue;}
  const node=el(m[1]);const ar=/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;let a:RegExpExecArray|null;const rest=inner.slice(m[0].length);
  while((a=ar.exec(rest)))node.attrs[a[1]]=decode(a[3]??a[4]??a[5]??'');
  top().children.push(node);if(!selfClose)stack.push(node);
 }
 return root;
}
/** First element (depth-first) — the document element. */
export const docElement=(r:XNode)=>r.name==='#document'?r.children[0]:r;

const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const escA=(s:string)=>esc(s).replace(/"/g,'&quot;');
/** Deterministic serialisation: 1-space indentation per level, attributes in insertion order, text escaped (leaf text kept
    verbatim so config indentation survives; whitespace-only text dropped),
    empty elements as <X/>; a trailing newline. Same tree → byte-identical output. */
export function serializeXml(n:XNode,decl=true):string{
 const out:string[]=[];if(decl)out.push('<?xml version="1.0" encoding="UTF-8"?>');
 const walk=(x:XNode,d:number)=>{const pad=' '.repeat(d),at=Object.entries(x.attrs).map(([k,v])=>` ${k}="${escA(v)}"`).join(''),t=x.text.trim()?(x.children.length?x.text.trim():x.text.replace(/\s+$/,'')):'';
  if(!x.children.length){out.push(t?`${pad}<${x.name}${at}>${esc(t)}</${x.name}>`:`${pad}<${x.name}${at}/>`);return;}
  out.push(`${pad}<${x.name}${at}>${t?esc(t):''}`);for(const c of x.children)walk(c,d+1);out.push(`${pad}</${x.name}>`);};
 walk(docElement(n),0);return out.join('\n')+'\n';
}

/* ---- small query helpers (case-insensitive tag names: files from different PT versions vary in case) */
const eq=(a:string,b:string)=>a.toUpperCase()===b.toUpperCase();
export const kids=(n:XNode|undefined,name?:string)=>n?n.children.filter(c=>!name||eq(c.name,name)):[];
export const kid=(n:XNode|undefined,name:string)=>n?.children.find(c=>eq(c.name,name));
/** Text of a direct child (or of the node itself when no name is given), trimmed. */
export const txt=(n:XNode|undefined,name?:string)=>((name?kid(n,name):n)?.text??'').trim();
/** All descendants with this tag name, document order. */
export function all(n:XNode|undefined,name:string):XNode[]{const out:XNode[]=[];const w=(x:XNode)=>{for(const c of x.children){if(eq(c.name,name))out.push(c);w(c);}};if(n)w(n);return out;}
/** Attribute lookup, case-insensitive. */
export const attr=(n:XNode|undefined,name:string)=>{if(!n)return undefined;const k=Object.keys(n.attrs).find(x=>eq(x,name));return k?n.attrs[k]:undefined;};
export const mk=(name:string,o:{attrs?:Record<string,string>;text?:string|number;children?:(XNode|undefined|false)[]}={}):XNode=>({name,attrs:o.attrs??{},text:o.text===undefined?'':String(o.text),children:(o.children??[]).filter((c):c is XNode=>Boolean(c))});
