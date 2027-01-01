/* One copy of the small text helpers. `tests/one-home.test.ts` fails when a file writes its own again. */
export const escHtml=(s:unknown)=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
/** safe inside a CSS attribute selector */
export const cssEsc=(s:string)=>typeof CSS!=='undefined'&&CSS.escape?CSS.escape(s):s.replace(/"/g,'\\"');
/** a file-name-safe name; `empty` is used when nothing is left */
export const slugOr=(s:string,empty:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||empty;
/** FNV-1a, 32 bit: a stable number for a name */
export const h32=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;};
/** the same, stepping by whole characters. Saved boards hold passwords hashed this way (cli/common.ts secret9): never swap it for h32, an emoji in a password would stop matching */
export const h32chars=(s:string)=>{let h=2166136261;for(const ch of s){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}return h>>>0;};
/** the longest start all of them share, whatever the case: what Tab can fill in */
export const lcp=(xs:string[])=>{if(!xs.length)return '';let p=xs[0];for(const x of xs)while(!x.toLowerCase().startsWith(p.toLowerCase()))p=p.slice(0,-1);return p;};
