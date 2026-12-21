/* Dedicated Memory Arcade workspace (#arcade):
   Visual mnemonics palace, Match Blitz memory game, Sequence Builder, and Multi-Vendor CLI Rosetta Reflex.
   Strictly uses the 6-step type scale (11/12/13/15/18/22px), 28px/32px/34px button system, and sandbox-safe search inputs. */
import {useEffect,useMemo,useState} from 'react';
import {
 MNEMONIC_CARDS,
 MATCH_PAIRS,
 SEQUENCE_PUZZLES,
 ROSETTA_ROUNDS,
 dealMatchBoard,
 scrambleSequence,
 loadArcadeProgress,
 saveArcadeProgress,
 type ArcadeProgress,
 type MatchDeckId,
 type MatchTile,
 type MnemonicCategory,
} from '../learn/memoryArcade.ts';
import {matchSearch} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import './memory-arcade.css';

type ArcadeTab='hooks'|'match'|'sequence'|'rosetta';

const CATEGORIES:readonly ('All'|MnemonicCategory)[]=[
 'All',
 'Layers & Addressing',
 'Routing & AD',
 'Switching & FHRP',
 'Ports & Numbers',
 'Optics, PoE & Wi-Fi',
 'VPN, Security & Overlay',
];

const DECKS:readonly [MatchDeckId,string][]=[
 ['mixed','All Mixed'],
 ['ad-routing','Routing & AD'],
 ['ports-numbers','Ports & Numbers'],
 ['standards-optics','IEEE 802 & Optics'],
 ['vendor-cli','Multi-Vendor CLI'],
];

export function MemoryArcade({
 onOpenExercise,
 onBackToBuilder,
}:{
 onOpenExercise:(exerciseId:string)=>void;
 onBackToBuilder:()=>void;
}){
 const [tab,setTab]=useState<ArcadeTab>('hooks');
 const [prog,setProg]=useState<ArcadeProgress>(loadArcadeProgress);
 const updateProg=(fn:(cur:ArcadeProgress)=>ArcadeProgress)=>{
  setProg(cur=>{const next=fn(cur);saveArcadeProgress(next);return next;});
 };

 // ---- Tab 1: Visual Memory Hooks & Mnemonics ----
 const [query,setQuery]=useState('');
 const [cat,setCat]=useState<'All'|MnemonicCategory>('All');
 const [quizOpen,setQuizOpen]=useState<Record<string,boolean>>({});
 const [quizPick,setQuizPick]=useState<Record<string,number>>({});

 const visibleCards=useMemo(()=>{
  const base=cat==='All'?MNEMONIC_CARDS:MNEMONIC_CARDS.filter(c=>c.category===cat);
  if(!query.trim())return base;
  return base.filter(c=>matchSearch(query,`${c.title} ${c.hook}`,`${c.category} ${c.hookSub} ${c.trap} ${c.rows.map(r=>`${r[0]} ${r[1]}`).join(' ')}`)>=0);
 },[cat,query]);

 const toggleMastered=(id:string)=>{
  updateProg(p=>{
   const next=!p.masteredCards[id];
   return {...p,masteredCards:{...p.masteredCards,[id]:next},xp:p.xp+(next?15:0)};
  });
 };

 // ---- Tab 2: Match Blitz ----
 const [deck,setDeck]=useState<MatchDeckId>('mixed');
 const [seed,setSeed]=useState<number>(101);
 const [timedMode,setTimedMode]=useState<boolean>(false);
 const [elapsedSec,setElapsedSec]=useState<number>(0);
 const tiles=useMemo(()=>dealMatchBoard(deck,seed,6),[deck,seed]);
 const [firstTile,setFirstTile]=useState<MatchTile|null>(null);
 const [matchedPairs,setMatchedPairs]=useState<Record<string,boolean>>({});
 const [wrongPair,setWrongPair]=useState<[string,string]|null>(null);
 const [moves,setMoves]=useState<number>(0);
 const [lastFact,setLastFact]=useState<string>('Select any card, then click its matching protocol, port, standard, or CLI partner.');

 const matchedCount=Object.keys(matchedPairs).length;
 const totalPairs=tiles.length/2;
 const boardComplete=totalPairs>0&&matchedCount===totalPairs;

 useEffect(()=>{
  if(tab!=='match'||!timedMode||boardComplete)return;
  const id=window.setInterval(()=>setElapsedSec(s=>s+1),1000);
  return()=>window.clearInterval(id);
 },[tab,timedMode,boardComplete]);

 const resetMatch=(nextDeck:MatchDeckId=deck,nextSeed=seed+1)=>{
  setDeck(nextDeck);
  setSeed(nextSeed);
  setFirstTile(null);
  setMatchedPairs({});
  setWrongPair(null);
  setMoves(0);
  setElapsedSec(0);
  setLastFact('Select any card, then click its matching partner.');
 };

 const clickTile=(t:MatchTile)=>{
  if(matchedPairs[t.pairId]||wrongPair)return;
  if(!firstTile){setFirstTile(t);return;}
  if(firstTile.tileId===t.tileId){setFirstTile(null);return;}
  const nextMoves=moves+1;
  setMoves(nextMoves);
  if(firstTile.pairId===t.pairId){
   const nextMatched={...matchedPairs,[t.pairId]:true};
   setMatchedPairs(nextMatched);
   setFirstTile(null);
   setLastFact(`✓ Matched! ${t.fact}`);
   if(Object.keys(nextMatched).length===totalPairs){
    updateProg(p=>{
     const prevBest=p.bestMatchMoves[deck];
     const best=prevBest===undefined?nextMoves:Math.min(prevBest,nextMoves);
     return {...p,bestMatchMoves:{...p.bestMatchMoves,[deck]:best},xp:p.xp+30};
    });
   }
  }else{
   const pair:[string,string]=[firstTile.tileId,t.tileId];
   setWrongPair(pair);
   setFirstTile(null);
   setLastFact('Not a pair — look closely at the protocol number, AD, wavelength, or vendor syntax and try again.');
   window.setTimeout(()=>setWrongPair(null),550);
  }
 };

 // ---- Tab 3: Sequence Builder ----
 const [seqIdx,setSeqIdx]=useState<number>(0);
 const [seqSeed,setSeqSeed]=useState<number>(7);
 const activePuzzle=SEQUENCE_PUZZLES[seqIdx%SEQUENCE_PUZZLES.length];
 const poolSteps=useMemo(()=>scrambleSequence(activePuzzle,seqSeed+seqIdx),[activePuzzle,seqSeed,seqIdx]);
 const [pickedSteps,setPickedSteps]=useState<string[]>([]);
 const [seqVerdict,setSeqVerdict]=useState<'idle'|'ok'|'bad'>('idle');

 const selectPuzzle=(idx:number)=>{
  setSeqIdx(idx);
  setPickedSteps([]);
  setSeqVerdict('idle');
 };

 const addStep=(step:string)=>{
  if(pickedSteps.includes(step))return;
  const next=[...pickedSteps,step];
  setPickedSteps(next);
  if(next.length===activePuzzle.steps.length){
   const ok=next.every((s,i)=>s===activePuzzle.steps[i]);
   setSeqVerdict(ok?'ok':'bad');
   if(ok){
    updateProg(p=>({...p,solvedSequences:{...p.solvedSequences,[activePuzzle.id]:true},xp:p.xp+25}));
   }
  }else{
   setSeqVerdict('idle');
  }
 };

 // ---- Tab 4: CLI Rosetta Reflex ----
 const [rosIdx,setRosIdx]=useState<number>(0);
 const [rosChoice,setRosChoice]=useState<number|undefined>(undefined);
 const activeRosetta=ROSETTA_ROUNDS[rosIdx%ROSETTA_ROUNDS.length];

 const pickRosetta=(idx:number)=>{
  if(rosChoice!==undefined)return;
  setRosChoice(idx);
  const ok=idx===activeRosetta.answer;
  updateProg(p=>{
   const streak=ok?p.rosettaStreak+1:0;
   return {...p,rosettaStreak:streak,bestRosettaStreak:Math.max(p.bestRosettaStreak,streak),xp:p.xp+(ok?15:0)};
  });
 };

 const masteredCount=MNEMONIC_CARDS.filter(c=>prog.masteredCards[c.id]).length;
 const solvedSeqCount=SEQUENCE_PUZZLES.filter(s=>prog.solvedSequences[s.id]).length;

 return <main className="mem-arcade" aria-label="Memory Arcade">
  <header className="ma-hero">
   <div className="ma-hero-copy">
    <span className="ma-kicker">MEMORY ARCADE · MNEMONICS &amp; RECALL GAMES</span>
    <h1>Lock networking into long-term memory</h1>
    <p>Visual memory hooks, Match Blitz, Sequence Builder, and Multi-Vendor CLI Reflex — every card links straight to a live topology so concepts stick by sight and by hand.</p>
   </div>
   <div className="ma-score-strip" role="region" aria-label="Memory mastery summary">
    <div className="ma-stat"><strong>{masteredCount}/{MNEMONIC_CARDS.length}</strong><span>Hooks locked in</span></div>
    <div className="ma-stat"><strong>{solvedSeqCount}/{SEQUENCE_PUZZLES.length}</strong><span>Sequences solved</span></div>
    <div className="ma-stat"><strong>{prog.bestRosettaStreak}</strong><span>Best CLI streak</span></div>
    <div className="ma-stat"><strong>{prog.xp} XP</strong><span>Memory score</span></div>
    <button type="button" className="ma-back-btn" onClick={onBackToBuilder}>Open Network Builder ▸</button>
   </div>
  </header>

  <nav className="ma-tabs" role="tablist" aria-label="Memory Arcade modes">
   <button type="button" role="tab" aria-selected={tab==='hooks'} className={tab==='hooks'?'is-on':''} onClick={()=>setTab('hooks')}>1 · Memory Hooks ({MNEMONIC_CARDS.length})</button>
   <button type="button" role="tab" aria-selected={tab==='match'} className={tab==='match'?'is-on':''} onClick={()=>setTab('match')}>2 · Match Blitz ({MATCH_PAIRS.length} pairs)</button>
   <button type="button" role="tab" aria-selected={tab==='sequence'} className={tab==='sequence'?'is-on':''} onClick={()=>setTab('sequence')}>3 · Sequence Builder ({SEQUENCE_PUZZLES.length})</button>
   <button type="button" role="tab" aria-selected={tab==='rosetta'} className={tab==='rosetta'?'is-on':''} onClick={()=>setTab('rosetta')}>4 · CLI Rosetta Reflex ({ROSETTA_ROUNDS.length})</button>
  </nav>

  {tab==='hooks'&&<section className="ma-section" aria-label="Visual memory hooks">
   <div className="ma-toolbar">
    <div className="ma-search-wrap">
     <SearchBar value={query} onChange={setQuery} ariaLabel="Search memory hooks and mnemonics" placeholder="Search mnemonics, protocols, ports, AD, STP, BGP, optics, VXLAN, IPv6…" count={visibleCards.length} total={MNEMONIC_CARDS.length}/>
    </div>
    <div className="ma-pills" role="group" aria-label="Filter mnemonic categories">
     {CATEGORIES.map(c=><button key={c} type="button" aria-pressed={cat===c} onClick={()=>setCat(c)}>{c}</button>)}
    </div>
   </div>

   <div className="ma-grid">
    {visibleCards.map(card=>{
     const locked=Boolean(prog.masteredCards[card.id]);
     const qOpen=Boolean(quizOpen[card.id]);
     const picked=quizPick[card.id];
     return <article key={card.id} className={`ma-card${locked?' is-locked':''}`} aria-label={card.title}>
      <div className="ma-card-top">
       <span className="ma-cat-badge">{card.category}</span>
       <button type="button" className={`ma-lock-btn${locked?' on':''}`} aria-pressed={locked} onClick={()=>toggleMastered(card.id)}>{locked?'✓ Locked in':'Mark locked in'}</button>
      </div>
      <h3>{card.title}</h3>
      <div className="ma-hook-box">
       <strong>{card.hook}</strong>
       <span>{card.hookSub}</span>
      </div>
      <dl className="ma-rows">
       {card.rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p className="ma-trap"><strong>Field trap:</strong> {card.trap}</p>

      {qOpen&&<div className="ma-quiz" role="region" aria-label={`Quick check: ${card.title}`}>
       <p className="ma-quiz-q">{card.check.q}</p>
       <div className="ma-quiz-choices">
        {card.check.choices.map((ch,idx)=>{
         const cls=picked===undefined?'':idx===card.check.answer?' is-ok':idx===picked?' is-bad':'';
         return <button key={ch} type="button" className={`ma-choice${cls}`} disabled={picked!==undefined} onClick={()=>{
          setQuizPick({...quizPick,[card.id]:idx});
          if(idx===card.check.answer&&!prog.masteredCards[card.id])toggleMastered(card.id);
         }}>{String.fromCharCode(65+idx)}. {ch}</button>;
        })}
       </div>
       {picked!==undefined&&<p className={`ma-quiz-why ${picked===card.check.answer?'ok':'bad'}`} role="status">
        <strong>{picked===card.check.answer?'✓ Spot on! ':'✕ Close — '}</strong>{card.check.why}
       </p>}
      </div>}

      <div className="ma-card-acts">
       <button type="button" onClick={()=>setQuizOpen({...quizOpen,[card.id]:!qOpen})}>{qOpen?'Hide quick check':'Test my memory'}</button>
       <button type="button" className="primary" onClick={()=>onOpenExercise(card.exerciseId)}>Practice: {card.exerciseLabel} ▸</button>
      </div>
     </article>;
    })}
   </div>
   {!visibleCards.length&&<div className="atlas-search-empty"><span>No memory hooks match “{query}”.</span><button type="button" onClick={()=>{setQuery('');setCat('All');}}>Clear filter</button></div>}
  </section>}

  {tab==='match'&&<section className="ma-section" aria-label="Match Blitz game">
   <div className="ma-game-bar">
    <div className="ma-pills" role="group" aria-label="Match Blitz deck">
     {DECKS.map(([id,lbl])=><button key={id} type="button" aria-pressed={deck===id} onClick={()=>resetMatch(id,seed+1)}>{lbl}</button>)}
    </div>
    <div className="ma-game-controls">
     <label className="ma-toggle"><input type="checkbox" checked={timedMode} onChange={e=>{setTimedMode(e.target.checked);setElapsedSec(0);}}/><span>Sprint timer{timedMode?` (${elapsedSec}s)`:' (Zen mode)'}</span></label>
     <span className="ma-pill-stat">Moves: <strong>{moves}</strong> · Matched: <strong>{matchedCount}/{totalPairs}</strong>{prog.bestMatchMoves[deck]!==undefined?` · Best: ${prog.bestMatchMoves[deck]} moves`:''}</span>
     <button type="button" className="primary" onClick={()=>resetMatch(deck,seed+1)}>New shuffle ↻</button>
    </div>
   </div>

   <p className="ma-fact-banner" role="status">{boardComplete?`★ Clean sweep in ${moves} moves${timedMode?` (${elapsedSec}s)`:''}! ${moves<=8?'★★★ Perfect memory!':moves<=11?'★★☆ Sharp recall!':'★☆☆ Board cleared!'} Click New shuffle for a fresh deal.`:lastFact}</p>

   <div className="ma-match-grid" role="group" aria-label="Match Blitz cards">
    {tiles.map(t=>{
     const isMatched=Boolean(matchedPairs[t.pairId]);
     const isSelected=firstTile?.tileId===t.tileId;
     const isWrong=wrongPair?.[0]===t.tileId||wrongPair?.[1]===t.tileId;
     return <button
      key={t.tileId}
      type="button"
      disabled={isMatched}
      aria-pressed={isSelected}
      className={`ma-tile${isMatched?' is-matched':''}${isSelected?' is-selected':''}${isWrong?' is-wrong':''}`}
      onClick={()=>clickTile(t)}
     >
      <span className="ma-tile-side">{t.side==='left'?'Prompt':'Match'}</span>
      <strong>{t.text}</strong>
     </button>;
    })}
   </div>
  </section>}

  {tab==='sequence'&&<section className="ma-section" aria-label="Sequence Builder puzzle">
   <div className="ma-pills" role="group" aria-label="Choose sequence puzzle">
    {SEQUENCE_PUZZLES.map((pz,i)=><button key={pz.id} type="button" aria-pressed={i===seqIdx} onClick={()=>selectPuzzle(i)}>
     {prog.solvedSequences[pz.id]?'✓ ':''}{pz.title}
    </button>)}
   </div>

   <article className="ma-seq-card">
    <div className="ma-seq-head">
     <div><h3>{activePuzzle.title}</h3><p>{activePuzzle.prompt}</p></div>
     <div className="ma-game-controls">
      <button type="button" disabled={!pickedSteps.length} onClick={()=>{setPickedSteps(s=>s.slice(0,-1));setSeqVerdict('idle');}}>Undo last</button>
      <button type="button" onClick={()=>{setPickedSteps([]);setSeqSeed(s=>s+1);setSeqVerdict('idle');}}>Reshuffle ↻</button>
     </div>
    </div>

    <div className="ma-seq-columns">
     <div className="ma-seq-col">
      <h4>Scrambled steps (click in order)</h4>
      <div className="ma-seq-list">
       {poolSteps.map(st=>{
        const used=pickedSteps.includes(st);
        return <button key={st} type="button" disabled={used} className={`ma-seq-btn${used?' is-used':''}`} onClick={()=>addStep(st)}>{st}</button>;
       })}
      </div>
     </div>
     <div className="ma-seq-col">
      <h4>Your sequence ({pickedSteps.length}/{activePuzzle.steps.length})</h4>
      <ol className="ma-seq-built">
       {activePuzzle.steps.map((expected,idx)=>{
        const got=pickedSteps[idx];
        const status=seqVerdict==='idle'?'':got===expected?'ok':'bad';
        return <li key={expected} className={status}>
         <span className="ma-seq-num">{idx+1}</span>
         <span>{got??'— tap the next step on the left —'}</span>
        </li>;
       })}
      </ol>
     </div>
    </div>

    {seqVerdict!=='idle'&&<div className={`ma-verdict ${seqVerdict}`} role="status">
     <strong>{seqVerdict==='ok'?'✓ Sequence locked in! ':'✕ Order mismatch — check the red step(s), click Undo last or Reshuffle, and try again. '}</strong>
     <span>{activePuzzle.takeaway}</span>
    </div>}
   </article>
  </section>}

  {tab==='rosetta'&&<section className="ma-section" aria-label="CLI Rosetta Reflex">
   <article className="ma-seq-card" key={activeRosetta.id}>
    <div className="ma-seq-head">
     <div>
      <span className="ma-cat-badge">Round {rosIdx+1} of {ROSETTA_ROUNDS.length} · Current streak: {prog.rosettaStreak} (Best: {prog.bestRosettaStreak})</span>
      <h3>{activeRosetta.goal}</h3>
     </div>
     <button type="button" className="primary" onClick={()=>{setRosIdx(i=>(i+1)%ROSETTA_ROUNDS.length);setRosChoice(undefined);}}>Next vendor round ▸</button>
    </div>

    <div className="ma-rosetta-prompt">
     <div>
      <small>{activeRosetta.sourceVendor}</small>
      <pre>{activeRosetta.sourceCmd}</pre>
     </div>
     <div>
      <small>Translate to → <strong>{activeRosetta.targetVendor}</strong></small>
      <div className="ma-rosetta-choices" role="group" aria-label={`Choose the ${activeRosetta.targetVendor} command`}>
       {activeRosetta.choices.map((ch,idx)=>{
        const cls=rosChoice===undefined?'':idx===activeRosetta.answer?' is-ok':idx===rosChoice?' is-bad':'';
        return <button key={ch} type="button" className={`ma-choice ma-code-choice${cls}`} disabled={rosChoice!==undefined} onClick={()=>pickRosetta(idx)}>
         <span className="ma-choice-letter">{String.fromCharCode(65+idx)}</span>
         <code>{ch}</code>
        </button>;
       })}
      </div>
     </div>
    </div>

    {rosChoice!==undefined&&<div className={`ma-verdict ${rosChoice===activeRosetta.answer?'ok':'bad'}`} role="status">
     <strong>{rosChoice===activeRosetta.answer?'✓ Exact vendor syntax! ':'✕ Not that OS — '}</strong>
     <span>{activeRosetta.explain}</span>
    </div>}
   </article>
  </section>}
 </main>;
}
