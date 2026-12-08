/* v43 mentor voice: one consistent, encouraging, concise voice across the app — guides, Check, the Protocol Lab and the
   Troubleshooting Academy. Every line celebrates or steadies, then explains WHY (at the learner's depth) and points at
   the next step. Deterministic: a seed rotates the wording so it never repeats twice in a row. */
import type {LearnerLevel} from './levels.ts';

export type MentorEvent='step-done'|'check-failed'|'guide-done'|'fault-found'|'ticket-solved'|'ticket-failed'|'hint-taken'|'wrong-guess'|'streak'|'level-up'|'badge'|'welcome-back'|'first-time'|'drill-right'|'drill-wrong'|'collateral'|'one-change';
export type MentorLine={text:string;why?:string;next?:string;tone:'celebrate'|'steady'|'nudge'};
type Ctx={name?:string;what?:string;why?:string;whyExpert?:string;next?:string;count?:number;title?:string;days?:number};

const LINES:Record<MentorEvent,{tone:MentorLine['tone'];say:((c:Ctx)=>string)[]}>={
 'step-done':{tone:'celebrate',say:[c=>`Nice — ${c.what??'that step'} is done.`,c=>`That works. ${c.what?`${c.what}: ✓`:''}`.trim(),()=>'Good. One more piece in place.']},
 'check-failed':{tone:'steady',say:[()=>'Not yet — and that is useful information.',()=>'Close. Let\'s see what the network is telling us.',()=>'Every failed check narrows it down. Look at the first clue.']},
 'guide-done':{tone:'celebrate',say:[c=>`You built it${c.title?`: ${c.title}`:''}. Everything checks out.`,()=>'Done — and you can explain why each piece is there. That is the real skill.',()=>'All green. Take a second to notice how much you just did.']},
 'fault-found':{tone:'celebrate',say:[c=>`Found it${c.what?`: ${c.what}`:''}. Evidence first, then the fix — exactly right.`,()=>'That is the root cause. Now one change, then re-test.',()=>'Good diagnosis. You proved it instead of guessing.']},
 'ticket-solved':{tone:'celebrate',say:[c=>`Ticket closed${c.title?` — ${c.title}`:''}. The user is back to work.`,()=>'Solved. Write down the lesson while it is fresh.',()=>'That is how incidents end: proven cause, one fix, re-tested.']},
 'ticket-failed':{tone:'steady',say:[()=>'Not solved this time — the review shows the path. Every senior engineer has a list of these.',()=>'Tough one. Read the evidence chain; next time it will take half the time.']},
 'hint-taken':{tone:'nudge',say:[()=>'Hints are fine. Try to say why the hint is true before you act on it.',()=>'Use the hint as a direction, not an answer: what would prove it?']},
 'wrong-guess':{tone:'nudge',say:[()=>'Not this one. What evidence would rule it in or out?',()=>'Before you guess again, run one command that would prove it.']},
 'streak':{tone:'celebrate',say:[c=>`${c.days??1} days in a row. Habits make engineers.`,c=>`Day ${c.days??1} of your streak — keep it going.`]},
 'level-up':{tone:'celebrate',say:[c=>`Level up: ${c.title??'new level'}. You earned it the hard way.`]},
 'badge':{tone:'celebrate',say:[c=>`Badge earned: ${c.title??''}.`]},
 'welcome-back':{tone:'steady',say:[c=>`Welcome back${c.name?`, ${c.name}`:''}. ${c.count?`${c.count} quick drill${c.count===1?' is':'s are'} due — two minutes.`:'Pick up where you left off.'}`]},
 'first-time':{tone:'steady',say:[()=>'Welcome. You do not need to know anything yet — we start with what a network is, and you will send your first ping in a few minutes.']},
 'drill-right':{tone:'celebrate',say:[()=>'Right — that one is sticking.',()=>'Yes. You will see this one again in a while, to lock it in.']},
 'drill-wrong':{tone:'steady',say:[()=>'Not quite — it will come back tomorrow. That is how memory works.',()=>'Good that it came up now and not during a real outage.']},
 'collateral':{tone:'nudge',say:[()=>'You changed things outside the fault. Undo what did not help — change one thing at a time.']},
 'one-change':{tone:'nudge',say:[()=>'One change, then re-test. That way you know what fixed it.']},
};
/** A mentor line for an event: text, a why at the learner's depth (when the caller has one), and the next step. */
export function mentor(ev:MentorEvent,c:Ctx={},level:LearnerLevel='beginner',seed=0):MentorLine{
 const e=LINES[ev],t=e.say[Math.abs(seed)%e.say.length](c);
 const why=level==='beginner'?c.why:c.whyExpert??c.why;
 return {text:t,...(why?{why}:{}),...(c.next?{next:c.next}:{}),tone:e.tone};
}
/** Avoid repeating the same line twice in a row for one event (keeps the voice fresh). */
export function mentorSeq(){const last:Partial<Record<MentorEvent,number>>={};return (ev:MentorEvent,c:Ctx={},level:LearnerLevel='beginner')=>{const n=(last[ev]??-1)+1;last[ev]=n;return mentor(ev,c,level,n);};}
