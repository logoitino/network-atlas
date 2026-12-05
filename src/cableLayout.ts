/* Direct-link ports are anchored to the actual physical positions around each equipment symbol. */
export function portPosition(kind:string,port:string):{x:number;y:number}{
 if(kind==='switch'){
  if(port.startsWith('Cu'))return {x:-46+Number(port.slice(2))*17,y:29};
  if(port.startsWith('Fo'))return {x:20+Number(port.slice(2))*18,y:29};
 }
 if(kind==='router')return {x:-38+ports.indexOf(port)*24,y:28};
 if(kind==='server')return {x:-28+ports.indexOf(port)*25,y:28};
 if(kind==='firewall')return {x:-35+ports.indexOf(port)*28,y:28};
 if(kind==='patch')return {x:-30+ports.indexOf(port)*45,y:28};
 return {x:38,y:10};
}
const ports=['Cu1','Cu2','Cu3','Cu4','Fo1','Fo2'];
