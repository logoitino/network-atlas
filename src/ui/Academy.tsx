import {useEffect,useMemo,useState} from 'react';
import type {Board} from '../board';
import type {LearnerLevel} from '../learn/levels';
import {TICKETS,ticket,startTicket,causeChoices,identify,repairChoices,applyRepair,checkSolved,coachQuestions,answerCoach,hint,review,completeTicket,dueDrills,answerDrill,nextTicket,levelOf,BADGES,METHODS,emptyAcademy,recordCommand,
 type Session,type AcademyProgress,type Review,type Tier,type QuickDrill,generateTicket,startGenerated,checkGenerated,incidentOf,incidentEvents,labLogins,setJournalNote,type Ticket} from '../learn/academy';
import {explainAny} from '../learn/explain.ts';
import {mentor} from '../learn/mentor.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {searchTickets} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import './academy.css';

type Props={board:Board;level?:LearnerLevel;progress?:AcademyProgress;onProgress:(p:AcademyProgress)=>void;
 /** replace the workspace board (start a ticket, apply a repair) */onBoard:(b:Board,msg:string)=>void;
 /** highlight a device (Show me) */onShow?:(deviceId:string)=>void;
 /** subscribe to CLI / host commands the learner types (for scoring) — return an unsubscribe */onCommands?:(cb:(device:string,line:string)=>void)=>()=>void;initialTicket?:string;onClose?:()=>void};
const TIERS:Tier[]=['beginner','intermediate','advanced','expert'];
type Run={id:string;session:Session;faultIds:Record<string,string>;broken:Board}|null;
/* Task 0 follow-up (Ian, 2026-12-10): opening another panel or tool closes the Academy like any panel, so a ticket in progress
   lives here, outside the component, and comes back when the Academy reopens (one Academy is mounted at a time). */
const kept:{run:Run;saved:{entry:string}|null;rev:Review|null;mine:string;earned:string[]}={run:null,saved:null,rev:null,mine:'',earned:[]};
/** a new board (exercise, lab, File ▸ New / Open, project) leaves the ticket behind: Builder's dismissToolboxes calls this */
export function forgetTicket(){Object.assign(kept,{run:null,saved:null,rev:null,mine:'',earned:[]});shown?.(null);} /* an open Academy goes back to its ticket board too */
/* commands count for the running ticket while the Academy is closed too (checker NO-GO: Inspect, Path, OSI… now close it): one
   subscription for the app's life, recording into `kept`; the mounted Academy, if any, mirrors it through `shown` */
let tracking=false,shown:((r:Run)=>void)|null=null;
function track(on?:(cb:(device:string,line:string)=>void)=>()=>void){if(!on||tracking)return;tracking=true;
 on((d,l)=>{const r=kept.run;if(r&&!r.session.fixedAt){kept.run={...r,session:recordCommand(r.session,d,l)};shown?.(kept.run);}});}
const mmss=(s:number)=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
/** v43 Troubleshooting Academy: pick a ticket, investigate on the real board, answer the coach, name the cause, repair,
    verify, then read the post-incident review and save your lesson. */
export function Academy({board,level='beginner',progress,onProgress,onBoard,onShow,onCommands,initialTicket,onClose}:Props){
 const p=progress??emptyAcademy();
 const [run,setRun]=useState<Run>(()=>kept.run);
 const [query,setQuery]=useState('');
 const [saved,setSaved]=useState<{entry:string}|null>(()=>kept.saved);
 const [now,setNow]=useState(Date.now()),[msg,setMsg]=useState<{text:string;ok?:boolean}|null>(null),[rev,setRev]=useState<Review|null>(()=>kept.rev),[mine,setMine]=useState(()=>kept.mine),[earned,setEarned]=useState<string[]>(()=>kept.earned),[drill,setDrill]=useState<{d:QuickDrill;picked?:number}|null>(null);
 const t=run?ticket(run.id)!:undefined;
 /* XP, streak, badges and the journal entry are saved the moment a ticket ends (solved or given up) — Back never loses them */
 const finish=(tk:Ticket,ses:Session,rv:Review)=>{if(saved)return;const r=completeTicket(p,tk,ses,rv.score,{questions:qs});onProgress(r.progress);setSaved({entry:r.progress.journal[r.progress.journal.length-1].id});setEarned(r.earned.length?r.earned:['__saved']);if(r.levelUp)setMsg({text:mentor('level-up',{title:r.levelUp},level).text,ok:true});};const qs=useMemo(()=>t&&run?coachQuestions(t,run.broken):[],[t,run?.broken]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(!run||run.session.fixedAt)return;const h=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(h);},[run]);
 useEffect(()=>{Object.assign(kept,{run,saved,rev,mine,earned});},[run,saved,rev,mine,earned]);
 useEffect(()=>{track(onCommands);shown=setRun;return()=>{if(shown===setRun)shown=null;};},[onCommands]);
 const lv=levelOf(p.xp),due=dueDrills(p);
 const generate=(tier:Tier)=>{const g=generateTicket({tier,seed:p.runs.length+Date.now()%997});if(!g){setMsg({text:'Could not make an incident on this network — try another tier.'});return;}const b=startGenerated(g);withViewTransition(()=>{setRun({id:g.ticket.id,session:b.session,faultIds:b.faultIds,broken:b.board});setRev(null);setMsg(null);setEarned([]);setSaved(null);setMine('');},{kind:'screen'});onBoard(b.board,`Ticket: ${g.ticket.title}`);};
 const start=(id:string)=>{const b=startTicket(id,Date.now(),p.runs.length);withViewTransition(()=>{setRun({id,session:b.session,faultIds:b.faultIds,broken:b.board});setRev(null);setMsg(null);setEarned([]);setSaved(null);setMine('');},{kind:'screen'});onBoard(b.board,`Ticket: ${ticket(id)!.title}`);};
 useEffect(()=>{if(initialTicket&&ticket(initialTicket)&&run?.id!==initialTicket)start(initialTicket);},[initialTicket]); // eslint-disable-line react-hooks/exhaustive-deps
 const matchedTickets=useMemo(()=>searchTickets(query),[query]);
 if(drill)return <section className="acad"><header><h3>Quick drill</h3></header><p>{drill.d.q}</p>
  {drill.d.choices.map((c,i)=><button key={c} className={`acad-choice${drill.picked===i?(i===drill.d.answer?' ok':' bad'):''}`} disabled={drill.picked!==undefined} onClick={()=>{setDrill({...drill,picked:i});onProgress(answerDrill(p,drill.d,i));}}>{c}</button>)}
  {drill.picked!==undefined&&<><p className="acad-mentor">{mentor(drill.picked===drill.d.answer?'drill-right':'drill-wrong',{},level).text} {drill.d.explain}</p><button onClick={()=>setDrill(null)}>Done</button></>}</section>;
 if(rev&&t&&run)return <section className="acad" aria-label="Post-incident review"><header><h3>Post-incident review</h3>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close">×</button>}</header>
  {run.session.fixedAt?<p className="acad-stars" aria-label={`${rev.score.stars} of 3 stars`}>{'★'.repeat(rev.score.stars)}{'☆'.repeat(3-rev.score.stars)} <b>{rev.score.total} pts</b></p>:<p className="acad-gaveup"><b>Gave up — review</b> · the lesson goes to your journal and comes back as a quick drill.</p>}
  <h4>Root cause</h4><ul>{rev.rootCauses.map(r=><li key={r.title}><span className="gf-layer">L{r.layer}</span> <b>{r.title}</b> — {r.explanation}</li>)}</ul>
  <h4>Chain of evidence</h4><ol className="acad-evidence">{rev.evidence.map(e=><li key={e}>{e}</li>)}</ol>
  <h4>Commands that prove it</h4>{rev.proofCommands.map(c=><div key={c.device}><span className="gf-dev">{c.device}</span><pre>{c.lines.join('\n')}</pre></div>)}
  <h4>The fix</h4>{rev.fixCommands.map(c=><div key={c.label}><span className="gf-dev">{c.device||'Hands-on'}</span> {c.label}{c.lines.length>0&&<pre>{c.lines.join('\n')}</pre>}</div>)}
  <div className="acad-paths"><div><h4>What a pro does</h4><ol>{rev.proPath.map(x=><li key={x}>{x}</li>)}</ol></div><div><h4>What you did</h4>{rev.yourPath.length?<ol>{rev.yourPath.map((x,i)=><li key={i}><code>{x}</code></li>)}</ol>:<p className="fine">No commands recorded.</p>}</div></div>
  <h4>Faster next time</h4><ul>{rev.fasterTips.map(x=><li key={x}>{x}</li>)}</ul>
  <details><summary>Score breakdown</summary><ul>{rev.score.parts.map(x=><li key={x.label}>{x.label}: {x.points>0?'+':''}{x.points}</li>)}</ul></details>
  <h4>Lesson learned</h4><p className="acad-lesson">{rev.lesson}</p>
  <label className="acad-mine">In your own words (added to your journal):<textarea value={mine} onChange={e=>setMine(e.target.value)} onBlur={()=>{if(saved&&mine.trim())onProgress(setJournalNote(p,saved.entry,mine));}} placeholder="What will you check first next time?"/></label>
  {saved&&<button onClick={()=>{if(mine.trim())onProgress(setJournalNote(p,saved.entry,mine));}} disabled={!mine.trim()}>Save note</button>}
  {earned.length>0&&<p className="acad-mentor">{earned.filter(b=>b!=='__saved').map(b=>`🏅 ${BADGES[b]?.title}`).join('  ')} {mentor(run.session.fixedAt?'ticket-solved':'ticket-failed',{title:t.title},level,p.runs.length).text}</p>}
  <div className="g-actions"><button onClick={()=>withViewTransition(()=>{setRun(null);setRev(null);},{kind:'screen'})}>Back to tickets</button>{earned.length>0&&<button className="primary" onClick={()=>start(nextTicket(p).id)}>Next ticket ▸</button>}</div></section>;
 if(run&&t){const s=run.session,el=Math.round(((s.fixedAt??now)-s.startedAt)/1000),cc=causeChoices(t,s.seed),rc=repairChoices(t,s.seed);
  return <section className="acad" aria-label={`Ticket ${t.title}`}><header><h3>{t.title}</h3><span className={`acad-tier t-${t.tier}`}>{t.tier}</span>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close">×</button>}</header>
   <blockquote className="acad-ticket"><p>{t.symptom}</p><cite>— {t.reporter}</cite></blockquote>
   {(()=>{const l=labLogins(t,run.broken);return l.length?<p className="acad-login"><b>Lab login</b> (lab credentials — never reuse real ones): {l.map((x,i)=><span key={x.deviceId}>{i>0?' · ':''}{x.device} enable secret <code>{x.enable}</code></span>)}</p>:null;})()}
   <p className="acad-timer" aria-live="off">⏱ {mmss(el)} <small>par {t.parMinutes}:00</small> · {s.commands.length} command{s.commands.length===1?'':'s'}{s.hints?` · ${s.hints} hint${s.hints===1?'':'s'}`:''}</p>
   {onShow&&<div className="gf-actions">{t.start.map(id=><button key={id} onClick={()=>onShow(id)}>Show {run.broken.devices.find(d=>d.id===id)?.name??id}</button>)}</div>}
   <details className="acad-coach" open><summary>Coach</summary>{qs.map(q=>{const a=s.coach[q.id];return <fieldset key={q.id}><legend>{q.q}</legend>
     {q.choices.map((c,i)=><button key={c} className={`acad-choice${a===i?(i===q.answer?' ok':' bad'):''}`} onClick={()=>{const r=answerCoach(s,q,i);setRun({...run,session:r.session});setMsg({text:r.feedback,ok:r.ok});}}>{c}</button>)}
     <small className="fine">{METHODS[q.method].title}</small></fieldset>;})}</details>
   <div className="acad-hints"><button onClick={()=>{const h=hint(t,board,s,level);setRun({...run,session:h.session});setMsg({text:`Hint ${h.level}/3: ${h.text}`});}} disabled={s.hints>=3}>{s.hints===0?'Hint':s.hints===1?'Bigger hint':s.hints===2?'Show the answer':'No more hints'}</button></div>
   <fieldset className="acad-identify"><legend>Root cause{t.faults.length>1?`s (${s.identified.length}/${t.faults.length})`:''}</legend>
    {cc.map(c=><button key={c} className="acad-choice" onClick={()=>{const r=identify(t,s,c);setRun({...run,session:r.session});setMsg({text:r.ok?`${mentor('fault-found',{what:c},level,s.identified.length).text} ${r.feedback}`:`${mentor('wrong-guess',{},level,s.wrongGuesses).text}`,ok:r.ok});}}>{c}</button>)}</fieldset>
   {rc.length>0&&<fieldset className="acad-repair"><legend>Hands-on repair</legend>{rc.map(c=><button key={c} className="acad-choice" onClick={()=>{const r=applyRepair(t,board,s,c,run.faultIds);setRun({...run,session:r.session});setMsg({text:r.feedback,ok:r.ok});if(r.ok)onBoard(r.board,r.feedback);}}>{c}</button>)}</fieldset>}
   {(()=>{const ev=incidentEvents(board,6);return ev.length?<details className="acad-logs"><summary>Logs ({ev.length})</summary><ul>{ev.map((e,i)=>{const x=explainAny(e.message,level);return <li key={i}><code>{e.text}</code>{x&&<small> — {x.meaning}</small>}</li>;})}</ul></details>:null;})()}
   <div className="g-actions"><button className="primary" onClick={()=>{const r=incidentOf(t.id)?checkGenerated(t.id,board,s):checkSolved(t,board,s,run.faultIds);setRun({...run,session:r.session});
     if(r.check.solved){setMsg({text:mentor('ticket-solved',{title:t.title},level,p.runs.length).text,ok:true});const rv=review(t,run.broken,board,r.session,level);setRev(rv);finish(t,r.session,rv);}
     else setMsg({text:`${mentor('check-failed',{},level,s.commands.length).text} ${[...r.check.remaining.map(x=>`${x.goal}: ${x.why}`),...r.check.hardware.map(h=>`Still broken: ${h}`)].join(' · ')}`,ok:false});}}>I fixed it — verify</button>
    <button onClick={()=>{const rv=review(t,run.broken,board,run.session,level);setRev(rv);finish(t,run.session,rv);}}>Give up & review</button></div>
   {msg&&<p className={`acad-mentor ${msg.ok===true?'ok':msg.ok===false?'bad':''}`} role="status">{msg.text}</p>}</section>;}
 return <section className="acad" aria-label="Troubleshooting Academy"><header><h3>Troubleshooting Academy</h3>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close">×</button>}</header>
  <div className="acad-me"><b>{lv.title}</b> · {p.xp} XP{lv.next?` · ${lv.next.xp-p.xp} to ${lv.next.title}`:''}{p.streak.days>1?` · 🔥 ${p.streak.days}-day streak`:''}
   {p.badges.length>0&&<div className="acad-badges">{p.badges.map(b=><span key={b} title={BADGES[b]?.how}>🏅 {BADGES[b]?.title}</span>)}</div>}</div>
  <p className="acad-mentor">{p.runs.length?mentor('welcome-back',{count:due.length},level).text:'Real incidents, real boards. Find the cause, fix it, and learn what a pro would have done.'}</p>
  <SearchBar value={query} onChange={setQuery} ariaLabel="Search troubleshooting tickets" placeholder="Search incident tickets & symptoms (VLAN, trunk, OSPF, BGP, DHCP, fiber)…" count={matchedTickets.length} total={TICKETS.length} compact onEnterFirst={()=>matchedTickets[0]&&start(matchedTickets[0].id)}/>
  {due.length>0&&!query.trim()&&<button className="primary" onClick={()=>setDrill({d:due[0]})}>{due.length} quick drill{due.length===1?'':'s'} due ▸</button>}
  {TIERS.map(tier=>{const list=matchedTickets.filter(x=>x.tier===tier);if(query.trim()&&!list.length)return null;return <section key={tier}><h4 className={`acad-tier t-${tier}`}>{tier} {!query.trim()&&<button className="acad-gen" onClick={()=>generate(tier)}>New random incident</button>}</h4><ul className="acad-list">{list.map(x=>{const best=Math.max(0,...p.runs.filter(r=>r.ticket===x.id).map(r=>r.stars));
   return <li key={x.id}><button onClick={()=>start(x.id)}><b>{x.title}</b><small>{x.symptom}</small><span className="acad-stars">{'★'.repeat(best)}{'☆'.repeat(3-best)}</span></button></li>;})}</ul></section>;})}
  {query.trim().length>0&&!matchedTickets.length&&<div className="atlas-search-empty"><span>No troubleshooting tickets match “{query}”.</span><button type="button" onClick={()=>setQuery('')}>Clear search</button></div>}
  {p.journal.length>0&&<details><summary>Lessons journal ({p.journal.length})</summary><ul>{[...p.journal].reverse().slice(0,20).map(e=><li key={e.id}><b>{ticket(e.ticket)?.title}</b>: {e.mine||e.lesson}</li>)}</ul></details>}
 </section>;
}
