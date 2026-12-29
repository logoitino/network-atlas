/* How a question about a situation is written. Rules (docs/LEARNING-PLAN.md): every wrong answer says why it is wrong, the tips teach
   the method and never name the answer, and an exhibit is real output of the situation's board (tests/situations.test.ts runs it). */
import type {ExamItem,ExamTrackId} from './examCenter.ts';
type Extra=Partial<Pick<ExamItem,'exhibit'|'shows'|'verifyCmd'|'labLink'>>;
export const single=(track:ExamTrackId)=>(id:string,domain:string,topic:string,situation:string,q:string,choices:string[],answer:number,whyNot:string[],explain:string,tips:[string,string,string],x:Extra={}):ExamItem=>
 ({id,track,domain,topic,format:'single',situation,q,choices,answer,whyNot,explain,tips:{lookFirst:tips[0],eliminate:tips[1],speedRule:tips[2]},...x});
export const multi=(track:ExamTrackId)=>(id:string,domain:string,topic:string,situation:string,q:string,choices:string[],answers:number[],whyNot:string[],explain:string,tips:[string,string,string],x:Extra={}):ExamItem=>
 ({id,track,domain,topic,format:'multi',pickCount:answers.length,situation,q,choices,answers,whyNot,explain,tips:{lookFirst:tips[0],eliminate:tips[1],speedRule:tips[2]},...x});
export const match=(track:ExamTrackId)=>(id:string,domain:string,topic:string,situation:string,q:string,pairs:[string,string][],explain:string,tips:[string,string,string],x:Extra={}):ExamItem=>
 ({id,track,domain,topic,format:'match',situation,q,pairs:pairs.map(([left,right])=>({left,right})),explain,tips:{lookFirst:tips[0],eliminate:tips[1],speedRule:tips[2]},...x});
