/* v49 citations: every fact the learning layer states can carry a source. `Cite` follows the truth-audit method
   (/tmp/atlas/truth/METHOD.md): a URL, the verbatim quote that supports the claim, the source tier, when it was checked, the
   product versions it applies to and a verdict. Seeded from the AUDIT-1 claims (citations.data.ts, generated from audit.json)
   and attached to Handbook cards, Why topics and message-catalogue entries by where each claim lives. Pure data + lookups. */
import {AUDIT_CLAIMS,AUDIT_CHECKED,type AuditClaim} from './citations.data.ts';

export type Verdict='verified'|'simplified'|'unverified'|'wrong';
export type Cite={url:string;quote:string;tier:'primary'|'secondary';checked:string;versions?:string;verdict:Verdict;
 /** the audit claim id (A001…) and the sentence it checked */id:string;claim:string;
 /** what was changed to make it true (applied corrections) / what still needs to change (open) */fixed?:string;fix?:string;owner?:string;/** fixed here, waiting for the auditor to close */pending?:boolean};
export type CiteKind='handbook'|'why'|'message'|'file';

/** Product versions a claim depends on (where the audit names one). */
const VERSIONS:Record<string,string>={A118:'ASHRAE TC 9.9 Thermal Guidelines, 2021 (5th edition)',A070:'iperf 2.x (iperf3 has no multicast)',A081:'Cisco IOS / IOS-XE HSRP v1/v2 defaults',A088:'VRRPv2/v3 (RFC 3768 / RFC 9568) default timers',A122:'ANSI/TIA-568.3-D'};
const toCite=(c:AuditClaim,verdict:Verdict=c.verdict):Cite=>({url:c.url,quote:c.quote,tier:c.tier,checked:AUDIT_CHECKED,...(VERSIONS[c.id]?{versions:VERSIONS[c.id]}:{}),verdict,id:c.id,claim:c.claim,...(c.fixed?{fixed:c.fixed}:{}),...(c.pending?{pending:true}:{}),...(c.fix?{fix:c.fix}:{}),...(c.owner?{owner:c.owner}:{})});

const BY=new Map<string,Cite[]>();
for(const c of AUDIT_CLAIMS)for(const [kind,id] of c.targets){const k=`${kind}:${id}`;const v=(c.split?.[k] as Verdict|undefined)??c.verdict;const arr=BY.get(k)??[];if(!arr.some(x=>x.id===c.id))arr.push(toCite(c,v));BY.set(k,arr);}

/** Citations for one Handbook card, Why topic, message-catalogue entry (by its id) or code location (`src/…:line`). */
export const citesFor=(kind:CiteKind,id:string):Cite[]=>BY.get(`${kind}:${id}`)??[];
/** Every audited claim with its current verdict (corrections applied in v49 are `verified` and carry `fixed`). */
export const allClaims=()=>AUDIT_CLAIMS.map(c=>({...toCite(c),targets:c.targets,area:c.area}));
/** The weakest verdict among a set of citations (wrong < unverified < simplified < verified) — what a UI badge should show. */
export function verdictOf(cs:Cite[]):Verdict|undefined{if(!cs.length)return;const rank:Verdict[]=['wrong','unverified','simplified','verified'];return rank.find(v=>cs.some(c=>c.verdict===v));}
/** What a fidelity badge says for a set of citations (the weakest verdict wins): label, a short note for simplified /
    open claims, the best source link (primary first) and a tooltip. Undefined when nothing on this item was audited. */
export function fidelity(cs?:Cite[]):{verdict:Verdict;label:string;note?:string;url?:string;sourceLabel:string;detail:string}|undefined{
 if(!cs||!cs.length)return;const v=verdictOf(cs)!;const worst=cs.filter(c=>c.verdict===v);const src=[...cs].filter(c=>c.url).sort((a,z)=>(a.tier==='primary'?0:1)-(z.tier==='primary'?0:1))[0];
 const host=(u:string)=>{try{return new URL(u).hostname.replace(/^www\./,'');}catch{return 'source';}};
 const label=v==='verified'?'Verified':v==='simplified'?'Simplified':v==='wrong'?'Under correction':'Not yet verified';
 const note=v==='simplified'?worst[0].fix?.split(/(?<=[.;])\s/)[0]:v==='wrong'?'being corrected':undefined;
 return {verdict:v,label,...(note?{note}:{}),...(src?{url:src.url}:{}),sourceLabel:src?`${src.tier==='primary'?'':'secondary: '}${host(src.url)}`:'',
  detail:`${cs.length} checked fact${cs.length===1?'':'s'} · checked ${cs[0].checked}${src?.versions?` · ${src.versions}`:''}${src?.quote?`\n“${src.quote.slice(0,220)}${src.quote.length>220?'…':''}”`:''}`};
}
/** Coverage for one surface: how many items carry at least one citation, out of how many. */
export function coverage(kind:Exclude<CiteKind,'file'>,ids:string[]):{kind:string;cited:number;total:number;pct:number;verdicts:Record<Verdict,number>}{
 const cited=ids.filter(id=>citesFor(kind,id).length).length;const verdicts:Record<Verdict,number>={verified:0,simplified:0,unverified:0,wrong:0};
 for(const id of ids)for(const c of citesFor(kind,id))verdicts[c.verdict]++;
 return {kind,cited,total:ids.length,pct:ids.length?Math.round(100*cited/ids.length):0,verdicts};
}
