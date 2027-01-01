/* One home for everything (docs/UI-STRUCTURE.md): finds the same action in two menus, the same helper written in two files,
   exports nobody uses, and the same block of CSS pasted again. `node scripts/oneHome.mjs` prints what it finds;
   tests/one-home.test.ts fails on it. What a button really does is checked by pressing it: tests/one-home.py. */
import ts from 'typescript';
import {globSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const read=f=>readFileSync(f,'utf8'),parse=(f,t=read(f))=>ts.createSourceFile(f,t,ts.ScriptTarget.Latest,true,f.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
const squeeze=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\s+/g,'');
/** "Health check — score…" and "Health check…" are the same words to a reader */
export const core=l=>l.split(/ — |…| \(|\?/)[0].trim().toLowerCase();

/** every entry of the builder's menu bar, as written in the source: where it is, its words, and what it runs */
export function menuEntries(src=read('src/Builder.tsx')){
 const sf=parse('Builder.tsx',src),out=[];let menus;
 const find=n=>{if(ts.isVariableDeclaration(n)&&n.name.getText(sf)==='menus'&&n.initializer&&ts.isArrayLiteralExpression(n.initializer))menus=n.initializer;else ts.forEachChild(n,find);};find(sf);
 if(!menus)throw new Error('the menu bar (const menus) was not found in Builder.tsx');
 const prop=(o,k)=>o.properties.find(p=>ts.isPropertyAssignment(p)&&p.name.getText(sf)===k)?.initializer;
 const words=e=>e?(ts.isStringLiteralLike(e)?e.text:ts.isTemplateExpression(e)?e.head.text:ts.isConditionalExpression(e)?words(e.whenTrue):''):'';
 const walk=(n,path)=>{if(ts.isObjectLiteralExpression(n)){const l=prop(n,'label');if(l){const name=words(l),kids=prop(n,'children')??prop(n,'items'),run=prop(n,'run'),at=[...path,name];
   if(run)out.push({menu:path[0],path:at.join(' ▸ '),label:name,run:squeeze(run.getText(sf))});else if(kids&&ts.isIdentifier(kids))out.push({menu:path[0],path:at.join(' ▸ '),label:name,run:'list:'+kids.text});
   if(kids)walk(kids,at);return;}}ts.forEachChild(n,c=>walk(c,path));};
 walk(menus,[]);return out.filter(e=>e.menu);
}
/** two entries that run the same code, or say the same words */
export function repeatedEntries(entries,allow=[]){
 const ok=(a,b)=>allow.some(x=>x.includes(a.path)&&x.includes(b.path)),out=[];
 entries.forEach((a,i)=>entries.slice(i+1).forEach(b=>{if(ok(a,b))return;if(a.run===b.run)out.push(`same action: “${a.path}” and “${b.path}”`);else if(a.label&&core(a.label)===core(b.label)&&a.path.split(' ▸ ').length===b.path.split(' ▸ ').length)out.push(`same words: “${a.path}” and “${b.path}”`);}));
 return out;
}
const sources=()=>globSync('src/**/*.{ts,tsx}').map(f=>f.replace(/\\/g,'/')).sort();
/** a helper with the same body in more than one file, whatever its own names are. Inside another function or component, only long
 *  ones (`inner` characters) count: short closures look alike everywhere */
export function repeatedHelpers(files=sources().map(f=>[f,read(f)]),min=60,inner=140){
 const by=new Map();
 for(const [f,t] of files){const sf=parse(f,t);
  const add=(name,fn,least)=>{if(!fn.body||squeeze(fn.body.getText(sf)).length<least)return;const mine=new Map();const own=n=>{if(ts.isIdentifier(n)){if(!mine.has(n.text))mine.set(n.text,'§'+mine.size);}else if(n.elements)n.elements.forEach(e=>e.name&&own(e.name));};
   const seek=n=>{if(ts.isParameter(n)||ts.isVariableDeclaration(n))own(n.name);ts.forEachChild(n,seek);};fn.parameters.forEach(seek);seek(fn.body);
   let k='';const write=n=>{if(ts.isTypeNode(n))return;if(!n.getChildCount(sf)){const x=n.getText(sf);k+=ts.isIdentifier(n)&&!(ts.isPropertyAccessExpression(n.parent)&&n.parent.name===n)&&!(ts.isPropertyAssignment(n.parent)&&n.parent.name===n)?mine.get(x)??x:x;k+=' ';return;}n.getChildren(sf).forEach(write);};write(fn.body);
   k=fn.parameters.length+'|'+k;if(!by.has(k))by.set(k,[]);by.get(k).push(`${f}:${name}`);};
  const walk=(n,top)=>{const least=top?min:inner;if(ts.isFunctionDeclaration(n)&&n.name)add(n.name.text,n,least);if(ts.isVariableDeclaration(n)&&n.initializer&&(ts.isArrowFunction(n.initializer)||ts.isFunctionExpression(n.initializer)))add(n.name.getText(sf),n.initializer,least);
   ts.forEachChild(n,c=>walk(c,top&&(ts.isSourceFile(n)||ts.isVariableStatement(n)||ts.isVariableDeclarationList(n))));};walk(sf,true);}
 return [...by.values()].filter(v=>new Set(v.map(x=>x.split(':')[0])).size>1).map(v=>[...new Set(v)].join(' = '));
}
/** a top-level function or value that nothing in the app, its tests or its scripts mentions */
export function unusedCode(){
 const files=sources().map(f=>[f,read(f)]),outside=[...globSync('tests/**/*.{ts,py}'),...globSync('scripts/*.{ts,mjs,py}'),'vite.config.mjs','index.html'].map(read).join('\n'),n=new Map();
 const count=t=>{for(const m of t.matchAll(/[A-Za-z_$][\w$]*/g))n.set(m[0],(n.get(m[0])??0)+1);};files.forEach(([,t])=>count(t));count(outside);
 return files.flatMap(([f,t])=>parse(f,t).statements.flatMap(s=>ts.isFunctionDeclaration(s)&&s.name?[s.name.text]:ts.isVariableStatement(s)?s.declarationList.declarations.filter(d=>ts.isIdentifier(d.name)).map(d=>d.name.text):[]).filter(x=>n.get(x)===1).map(x=>`${f}:${x}`));
}
/** how many blocks of CSS (70 characters or more) are written out more than once */
export function repeatedCss(files=globSync('src/**/*.css').map(f=>[f,read(f)])){
 const by=new Map();for(const [f,t] of files)for(const m of t.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g)){const b=m[2].trim().replace(/\s+/g,' ');if(b.length<70)continue;if(!by.has(b))by.set(b,[]);by.get(b).push(`${f.split('/').pop()} ${m[1].trim().slice(0,60)}`);}
 return [...by].filter(([,v])=>v.length>1).map(([b,v])=>`${v.join(' | ')} {${b.slice(0,60)}…}`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const show=(t,l)=>{console.log(`${t}: ${l.length}`);l.forEach(x=>console.log('  '+x));};
 show('menu entries repeated',repeatedEntries(menuEntries()));show('helpers repeated',repeatedHelpers());show('unused code',unusedCode());show('CSS repeated',repeatedCss());
}
