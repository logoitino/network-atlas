/* Fixture for tests/world-sites.py and world-sites.test.ts: a house, a data center and a street cabinet that is in no building. */
import {blank,serializeBoard,type Board} from '../src/board.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {importAsSiteDetailed,updateSite} from '../src/world/sites.ts';
export function worldSitesBoard():{board:Board;home:string;dc:string;cabinet:string}{
 let b:Board=blank();
 const h=importAsSiteDetailed(b,planNetwork(defaultRequest('home')).board,'home');b=updateSite(h.board,h.site.id,{name:'Smith House'});
 const d=importAsSiteDetailed(b,planNetwork(defaultRequest('data-center')).board,'datacenter');b=updateSite(d.board,d.site.id,{name:'DC-East'});
 const sw=b.devices.find(x=>x.kind==='switch'&&x.site===h.site.id)!;const cab={...sw,id:'street-cab-1',name:'Street cabinet SW',x:sw.x+900,y:sw.y+600,rack:'',unit:1};delete (cab as {site?:string}).site;delete (cab as {zone?:string}).zone;
 b={...b,devices:[...b.devices,cab]};
 return {board:b,home:h.site.id,dc:d.site.id,cabinet:cab.id};
}
if(process.argv[1]?.endsWith('world-sites-board.ts'))process.stdout.write(serializeBoard(worldSitesBoard().board));
