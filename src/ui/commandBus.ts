/** v43: every command the learner types in any console (live CLI, host shell, dock console) — the Academy counts them
    for scoring and the evidence trail. */
type Cb=(device:string,line:string,output?:string)=>void;
const subs=new Set<Cb>();
export function emitCommand(device:string,line:string,output?:string){const l=line.trim();if(!l)return;for(const f of subs){try{f(device,l,output);}catch{/* a subscriber never breaks a console */}}}
export function onCommand(f:Cb):()=>void{subs.add(f);return()=>{subs.delete(f);};}
