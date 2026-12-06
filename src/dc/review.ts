/* One design review over every DC rule set: core (power / cooling / space), liquid, structured cabling and facility/Tier. */
import type {Board,Site} from '../board.ts';
import {calc,groupIssues,issues,type DcCalc,type DcIssue} from './model.ts';
import {liquidIssues} from './liquid.ts';
import {cablingIssues} from './structured.ts';
import {facilityIssues} from './facility.ts';
export function allIssues(board:Board,site:Site|string,pre?:DcCalc):DcIssue[]{
 const c=pre??calc(board,site);
 const core=issues(board,site,c,{grouped:false});
 const seen=new Set<string>(),out=[...core,...liquidIssues(board,site),...cablingIssues(board,site),...facilityIssues(board,site)].filter(i=>{if(seen.has(i.id))return false;seen.add(i.id);return true;});
 return groupIssues(out);
}
