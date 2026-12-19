/* Try only the browser's supported clipboard path. A denied write is not a copy. */
export async function copyText(text:string):Promise<boolean>{
 if(!text.trim())return false;
 try{const clipboard=globalThis.navigator?.clipboard;if(!clipboard?.writeText)return false;await clipboard.writeText(text);return true;}catch{return false;}
}
