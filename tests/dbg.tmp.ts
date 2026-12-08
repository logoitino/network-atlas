import {audit} from './suggestions-vendor.test.ts';
const {checked,bad}=audit();console.log('checked',checked,'bad',bad.length);const by=new Map<string,number>();for(const b of bad){const k=b.match(/\[([^\]:]+)/)?.[1]??'?';by.set(k,(by.get(k)??0)+1);}console.log([...by]);
const seen=new Set<string>();for(const b of bad){const k=b.replace(/^\S+ /,'').slice(0,60);if(seen.has(k))continue;seen.add(k);console.log(b.slice(0,220));}
