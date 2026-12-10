/* v49 one keyboard policy: single-letter shortcuts need Alt / Option (never a bare letter), and none fire while you type. */
export const isMac=typeof navigator!=='undefined'&&/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent);
/** how an Alt shortcut is written for this platform: ⌥V on a Mac, Alt+V elsewhere */
export const altKey=(k:string)=>isMac?`⌥${k}`:`Alt+${k}`;
/** focus is somewhere you type: a field, a contenteditable, a CLI / console / terminal panel */
export function isTypingTarget(t:EventTarget|null|undefined):boolean{
 return t instanceof Element&&Boolean(t.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),.terminal,.xterm,.live-cli,.cli-log-wrap,.console-panel,.bd-console,[data-cli],[role=textbox]'));}
