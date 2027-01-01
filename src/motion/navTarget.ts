/* Pure navigation & Learn-screen handoff helper.
   - Prevents double view transitions when Workspace.go() updates location.hash and triggers hashchange.
   - Replaces the fragile 60 ms setTimeout + CustomEvent race when opening Learning Path, Protocol Lab,
     Academy, Field Handbook, Skill Drills, or Procedures from Project Studio / Exercises / Classic Lab. */

export type LearnScreenTarget=
 |{kind:'path'}
 |{kind:'exercise';id:string}
 |{kind:'dayone';lessonId:string;title:string}
 |{kind:'howto';scenarioId:string;title:string}
 |{kind:'mission';missionId:string;title:string}
 |{kind:'protolab';scenario?:string}
 |{kind:'academy';ticketId?:string}
 |{kind:'handbook';card?:string}
 |{kind:'drills';deck?:string}
 |{kind:'coach';tab?:'ask'|'ccna';query?:string}
 |{kind:'procedures';procId?:string}
 |{kind:'builds'}
 |{kind:'bootcamp';trackId?:'cisco-ccna'|'arista-ace-a'|'juniper-jncia'|'aruba-acsa';moduleIdx?:number}
 |{kind:'liveops';tab?:'cli'|'json'|'collector'};

let pending:LearnScreenTarget|null=null;
const listeners=new Set<(t:LearnScreenTarget)=>void>();

/** True when a hashchange navigated to a genuinely different page and should run its own view transition. */
export function shouldRunHashTransition(currentPage:string,nextPage:string):boolean{
 return currentPage!==nextPage;
}

/** Open a Learning screen inside Builder: delivers synchronously when Builder is mounted, else queues for mount. */
export function requestLearnScreen(target:LearnScreenTarget):void{
 if(listeners.size>0){
  pending=null;
  for(const fn of listeners)fn(target);
  return;
 }
 pending=target;
}

/** Consume any queued Learning screen target once Builder mounts. */
export function consumeLearnScreen():LearnScreenTarget|null{
 const out=pending;
 pending=null;
 return out;
}

/** Subscribe Builder to live Learn-screen requests; returns an unsubscribe function. */
export function subscribeLearnScreen(fn:(t:LearnScreenTarget)=>void):()=>void{
 listeners.add(fn);
 return ()=>{listeners.delete(fn);};
}
