/* How much teaching the UI shows for each learner level. */
export type LearnerLevel='beginner'|'intermediate'|'expert';
export type LevelPolicy={
 showWhy:boolean;          // "why it matters" line on teaching cards
 showConcept:boolean;      // one-line concept on cards and tasks
 cliTips:boolean;          // inline CLI tips / autocomplete explanations
 autoQuiz:'never'|'sometimes'|'often'; // pop a check question after a teaching moment
 hintAfterFails:number;    // offer the task hint after this many failed checks
 suggestionsLimit:number;  // max assistant suggestions shown at once
 explainToasts:boolean;    // toast a teaching card after each meaningful change
};
const POLICY:Record<LearnerLevel,LevelPolicy>={
 beginner:{showWhy:true,showConcept:true,cliTips:true,autoQuiz:'often',hintAfterFails:1,suggestionsLimit:3,explainToasts:true},
 intermediate:{showWhy:true,showConcept:false,cliTips:true,autoQuiz:'sometimes',hintAfterFails:2,suggestionsLimit:5,explainToasts:true},
 expert:{showWhy:false,showConcept:false,cliTips:false,autoQuiz:'never',hintAfterFails:4,suggestionsLimit:8,explainToasts:false},
};
export const LEARNER_LEVELS:LearnerLevel[]=['beginner','intermediate','expert'];
export function levelPolicy(level:LearnerLevel):LevelPolicy{return {...(POLICY[level]??POLICY.beginner)};}
/** Whether to ask a quiz question after the n-th teaching moment (deterministic: often = every 2nd, sometimes = every 5th). */
export function shouldQuiz(level:LearnerLevel,momentCount:number):boolean{const q=levelPolicy(level).autoQuiz;return q==='often'?momentCount>0&&momentCount%2===0:q==='sometimes'?momentCount>0&&momentCount%5===0:false;}
