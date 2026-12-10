/* The start screen's three doors. Each door's words promise exactly what chooseExperience (onboarding.ts) then does:
   "I'm new" goes straight into Day one (learn's lessons, in the guide panel), "I know some" gets the short app first run,
   engineers get everything (tests/docs-planner-ui.test.ts holds them together). */
import type {Experience} from './onboarding.ts';
import {DAY_ONE} from '../../learn/dayOne.ts';

export const DOORS:{id:Experience;title:string;sub:string;what:string}[]=[
 {id:'new',title:"I'm new to networking",sub:'Start from zero',what:`Day one: ${DAY_ONE.length} short lessons that teach by doing — put two computers on the map, cable them, give them addresses and send your first ping, then add a switch and a router. Fewer tools at first; more unlock as you go.`},
 {id:'some',title:'I know some',sub:'Home or small-office basics',what:'Skip the very basics. A short guided first run shows you the app, and simulation, labs and the Data Center are ready when you are.'},
 {id:'engineer',title:"I'm an engineer",sub:'Give me everything',what:'Every tool, CLI and workspace from the start. Load a lab or start building — the guides are there if you want them.'},
];
