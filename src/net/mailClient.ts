/* Desktop e-mail client (PT-style): account settings live in net.mail; Send uses SMTP (rt.mailSend), Receive downloads by POP3
   (rt.mailReceive, which empties the server mailbox) into a per-device local inbox kept for the session. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime,SimEvent} from './types.ts';
export type MailAccount={name?:string;address:string;user:string;password:string;smtp:string;pop3:string};
export type MailMessage={from:string;to:string;subject:string;body:string;received?:number};
const INBOX=new Map<string,MailMessage[]>();
export const mailAccount=(d:Device):MailAccount|undefined=>(d.net as {mail?:MailAccount}|undefined)?.mail;
/** Validate and store the account (returns a problem string, or the new board). */
export function setMailAccount(b:Board,deviceId:string,a:MailAccount):{board?:Board;problem?:string}{
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.address))return {problem:'Email address must look like user@domain.'};
 if(!a.user)return {problem:'Enter the user name for the mail server.'};if(!a.smtp)return {problem:'Enter the outgoing (SMTP) server.'};if(!a.pop3)return {problem:'Enter the incoming (POP3) server.'};
 return {board:{...b,devices:b.devices.map(d=>d.id===deviceId?{...d,net:{...(d.net??{}),mail:{...a}} as Device['net']}:d)}};
}
export function sendMail(b:Board,rt:NetRuntime,deviceId:string,msg:{to:string;subject:string;body:string}):{ok:boolean;message:string;events:SimEvent[]}{
 if(!rt.mailSend)return {ok:false,message:'E-mail is not available in this build.',events:[]};
 if(!/^[^@\s]+@[^@\s]+$/.test(msg.to))return {ok:false,message:'Enter a recipient address (user@domain).',events:[]};
 const r=rt.mailSend(b,deviceId,msg);return {ok:r.ok,message:r.summary,events:r.events};
}
/** POP3 download: new messages are appended to the local inbox (newest first in `inbox`). */
export function receiveMail(b:Board,rt:NetRuntime,deviceId:string,now=Date.now()):{ok:boolean;message:string;fresh:number;inbox:MailMessage[];events:SimEvent[]}{
 if(!rt.mailReceive)return {ok:false,message:'E-mail is not available in this build.',fresh:0,inbox:inboxOf(deviceId),events:[]};
 const r=rt.mailReceive(b,deviceId);if(r.ok&&r.messages.length)INBOX.set(deviceId,[...inboxOf(deviceId),...r.messages.map(m=>({...m,received:now}))]);
 return {ok:r.ok,message:r.summary,fresh:r.ok?r.messages.length:0,inbox:inboxOf(deviceId),events:r.events};
}
export const inboxOf=(deviceId:string):MailMessage[]=>[...(INBOX.get(deviceId)??[])];
export const deleteMail=(deviceId:string,i:number)=>{const l=inboxOf(deviceId);l.splice(i,1);INBOX.set(deviceId,l);return l;};
export const clearInboxes=()=>INBOX.clear();
