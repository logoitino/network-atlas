/* What to work on today, and the record of what is finished (docs/PERFECTED.json).
   node --experimental-strip-types scripts/rotation.ts [YYYY-MM-DD]      today's work: only what is not perfected yet
   … scripts/rotation.ts status                                          how far every slot is
   … scripts/rotation.ts sign <unit> --commit=<sha> --checker="GO …" --checks="truth|faceplate|…" [--limits="…|…"]
   … scripts/rotation.ts open <unit> --points="truth: what is wrong and how you know|…" */
import {pathToFileURL} from 'node:url';
import {ROTATION,denverDate,groupForDate} from '../src/deviceRotation.ts';
import {ALL_UNITS,readLedger,reopen,save,sign,stateOf,unitsOf,workFor,type Ledger} from './perfected.ts';
import {EXAM_TRACKS,examItemsForTrack,type ExamTrackId} from '../src/learn/examCenter.ts';
import {OPTIC_MODULES,OPTIC_TYPES} from '../src/opticsCatalog.ts';
import {MODULE_BAYS,MODULE_CARDS} from '../src/panels.ts';
import {SPECS} from '../src/specs/index.ts';

/** Per host: the cards its bays take now, and the modules its own spec lists that cannot be seated. Names are compared by the text before "(". */
export function moduleGaps(hosts:readonly string[]):{host:string;seats:string[];listedButNotSeatable:string[]}[]{
 const pid=(s:string)=>s.split('(')[0].trim().toUpperCase().replace(/^7800R4C?-(36\w+?)(-LC)?$/,'7800R4-$1');
 return hosts.map(host=>{const seats=[...new Set((MODULE_BAYS[host]??[]).flatMap(b=>b.options))],have=new Set(seats.map(pid));
  return {host,seats,listedButNotSeatable:(SPECS[host].uplinkModules??[]).map(u=>u.pid).filter(p=>!/slots?\)/.test(p) /* a bay count, not a module */&&!have.has(pid(p)))};});
}
/** Per blueprint domain: questions now, and how many more bring it to its weight in a bank of `target`. */
export function examGaps(track:ExamTrackId,target=120):{domain:string;weightPct:number;have:number;add:number}[]{
 const items=examItemsForTrack(track);
 return EXAM_TRACKS.find(t=>t.id===track)!.domains.map(d=>{const have=items.filter(i=>i.domain===d.id).length;return {domain:d.id,weightPct:d.weightPct,have,add:Math.max(0,Math.round(target*d.weightPct/100)-have)};});
}

/** How often the right answer of a one-choice question is the longest choice. By chance it would be about 25%; the finish line is 40%. */
export function longestIsRight(track:ExamTrackId):{n:number;of:number}{
 const s=examItemsForTrack(track).filter(i=>i.format==='single');return {n:s.filter(i=>i.choices!.every((c,k)=>k===i.answer||c.length<=i.choices![i.answer!].length)).length,of:s.length};
}

const arg=(name:string)=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3);
const list=(s?:string)=>(s??'').split('|').map(x=>x.trim()).filter(Boolean);

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [cmd,unit]=process.argv.slice(2),today=denverDate(new Date()),ledger=readLedger();
 if(cmd==='sign'){save(sign(ledger,unit,{date:today,commit:arg('commit')??'',checker:arg('checker')??'',checks:list(arg('checks')),limits:list(arg('limits'))}));console.log(`${unit} is perfected.`);}
 else if(cmd==='open'){save(reopen(ledger,unit,today,list(arg('points'))));console.log(`${unit} is open.`);}
 else if(cmd==='status'){
  for(const s of ROTATION){const u=unitsOf(s),done=u.filter(x=>stateOf(x,ledger)==='perfected').length;console.log(`${done===u.length?'DONE':'    '} ${s.id}: ${done} of ${u.length} perfected`);}
  const all=ALL_UNITS();console.log(`Total: ${all.filter(x=>stateOf(x,ledger)==='perfected').length} of ${all.length}`);
 }else show(cmd??today,ledger);
}
function show(date:string,ledger:Ledger){
 const w=workFor(date,ledger),{day,cycle,group}=groupForDate(date);
 if(!w){console.log(`${date}: EVERYTHING IS PERFECTED. Maintenance only: run the checks, change nothing, publish nothing unless one fails.`);return;}
 const g=w.slot;
 console.log(`${date} · cycle ${cycle}, day ${day} · ${g.kind} · ${g.id} · ${g.title}`);
 if(w.skipped)console.log(`(${group.id}${w.skipped>1?` and ${w.skipped-1} more`:''} already perfected, so this is the next slot with work)`);
 const units=unitsOf(g);console.log(`Perfected, leave alone: ${units.filter(u=>!w.todo.includes(u)).join(', ')||'none yet'}`);
 console.log('To do:');
 for(const u of w.todo){const s=stateOf(u,ledger),e=ledger[u];console.log(`- ${u}: ${s==='new'?'never checked':s==='changed'?`data changed since sign-off on ${e.date}; re-check it, change it only if a check fails`:`open: ${(e as {open:string[]}).open.join(' | ')}`}`);}
 if(g.kind==='modules'){
  console.log('Measured now:');
  for(const r of moduleGaps(g.hosts.filter(h=>w.todo.includes(`modules:${h}`))))console.log(`- ${r.host}: ${r.seats.length?`${r.seats.length} cards can be seated (${r.seats.join(', ')})`:'no module bay yet'}${r.listedButNotSeatable.length?`; in its spec but not seatable: ${r.listedButNotSeatable.join(', ')}`:''}`);
  for(const s of g.speedsG.filter(x=>w.todo.includes(`optics:${x}`))){const types=Object.values(OPTIC_TYPES).filter(t=>t.speedG===s);console.log(`- ${s}G: ${types.map(t=>`${t.id} (part numbers: ${OPTIC_MODULES.filter(m=>m.type===t.id).length})`).join(', ')}`);}
 }
 if(g.kind==='exam'){
  console.log('Measured now:');
  for(const t of EXAM_TRACKS.filter(t=>g.track==='exam-center'||t.id===g.track)){const it=examItemsForTrack(t.id),n=(f:string)=>it.filter(i=>i.format===f).length;
   console.log(`${t.title}: ${it.length} questions (${n('single')} single, ${n('multi')} choose-several, ${n('match')} matching, ${it.filter(i=>i.exhibit).length} with an exhibit, ${it.filter(i=>i.situation).length} with a situation)`);
   const l=longestIsRight(t.id);console.log(`- the right answer is the longest choice in ${l.n} of ${l.of} (${Math.round(100*l.n/l.of)}%, finish line 40% or less); reasons for the wrong answers are missing in ${it.filter(i=>i.choices&&!i.whyNot).length} questions`);
   for(const r of examGaps(t.id))console.log(`- ${r.domain}: ${r.have} questions, ${r.weightPct}% of the exam, ${r.add?`${r.add} short of the finish line`:'at the finish line: add none'}`);}
 }
}
