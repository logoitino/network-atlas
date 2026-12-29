/* v46: Studio → Builder bridge. The Studio is its own workspace; a MOP step's "Type it" / "Do it for me" and "Open in …" hand a
   request to the Builder, which may not be mounted yet — it takes the pending request when it mounts (or at once via the event). */
export type StudioRun={mode:'type'|'do';device?:string;lines:string[];label:string};
let pending:StudioRun|null=null;
export function requestRun(r:StudioRun){pending=r;if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:studio-run',{detail:r}));}
export function takeRun():StudioRun|null{const p=pending;pending=null;return p;}
/** The Handbook panel opens on one card (from a Materials row, a design check or a Pro tip). */
export function openHandbook(cardId?:string){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:handbook',{detail:cardId??''}));}
/** "Open in Network Builder / Diagram / Data Center / World" from the Studio: what to load once the Builder is showing. */
export type StudioOpen={lab?:string|import('../../board').Board;diagram?:boolean;name?:string;/** says where the board came from; without it the message names Project Studio */note?:string};
let pendingOpen:StudioOpen|null=null;
export function requestOpen(o:StudioOpen){pendingOpen=o;if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:studio-open',{detail:o}));}
export function takeOpen():StudioOpen|null{const p=pendingOpen;pendingOpen=null;return p;}
/** File ▸ New project…: start a fresh project (the Studio reads it when it mounts) */
export function newProject(){try{localStorage.removeItem('atlas.studio.project');}catch{/* */}if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:studio-new'));}
/** A Handbook card's "Do it in the app" link (lab, how-to, exercise, Protocol Lab, Academy, DC guide, Day one) — the Builder opens it. */
export type HandbookLinkReq={kind:'lab'|'howto'|'exercise'|'protocol-lab'|'academy'|'dc-guide'|'day-one';id:string;label:string};
let pendingLink:HandbookLinkReq|null=null;
export function requestLink(l:HandbookLinkReq){pendingLink=l;if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:handbook-link',{detail:l}));}
export function takeLink():HandbookLinkReq|null{const p=pendingLink;pendingLink=null;return p;}
