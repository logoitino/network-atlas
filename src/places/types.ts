/* A place is a real building you can picture (a bank, a hospital, an airport) with the network it needs. The spec says which rooms it has,
   what is plugged in there and who may talk to whom; build.ts turns it into a working board, one stage at a time. */
import type {Kind,SiteKind,SiteZoneKind} from '../board.ts';
import type {ApplianceModel} from '../references.ts';

export const PLACE_IDS=['bank','hospital','airport'] as const;
export type PlaceId=typeof PLACE_IDS[number];
/** What a room is used for: decides its furniture in the 3D building (furnish.ts). */
export const ROOM_USES=['atm','teller','vault','security','office','reception','ward','theatre','imaging','pharmacy','checkin','gate','baggage','tower','comms','cafe'] as const;
export type RoomUse=typeof ROOM_USES[number];
export type Gear={/** name prefix: ATM → ATM-01 … */name:string;kind:Kind;model:ApplianceModel;count:number;/** a Wi-Fi client of this room's access points (no cable) */wifi?:boolean;/** keeps one address for life instead of taking a lease */fixed?:boolean};
export type Room={id:string;name:string;use:RoomUse;zone:SiteZoneKind;floor:number;/** metres inside the building */x:number;y:number;w:number;h:number;/** VLAN its devices use */vlan?:number;gear:Gear[]};
export type PlaceVlan={id:number;name:string;/** in plain words */who:string;color:string;/** what its devices may reach; everything else is denied. 'internet' = the internet and nothing inside */only?:'internet'|{server:string;port:number}[]};
export type PlaceServer={name:string;what:string;/** in the data center miles away, or in this building's own server room */at:'here'|'dc';ports:number[]};
export type PlaceTest={id:string;question:string;/** device names */from:string;to:string;port?:number;expect:'reach'|'block';/** first stage where the question makes sense */since:StageId;/** why the answer matters */why:string};
export const STAGE_LIST=['building','core','departments','rooms-1','rooms-2','rooms-3','datacenter','tunnel','rules'] as const;
export type StageId=typeof STAGE_LIST[number];
export type PlaceSpec={
 id:PlaceId;title:string;/** "a bank" */a:string;blurb:string;learn:string[];
 site:{name:string;kind:SiteKind;w:number;h:number;floors:number;address:string;/** the ground in front of the building (map units: 0.1 m) */yard:{name:string;h:number}};
 dc:{name:string;distanceKm:number};
 rooms:Room[];vlans:PlaceVlan[];servers:PlaceServer[];tests:PlaceTest[];
 /** the rooms plugged in at each of the three room stages, with what to say about them */fill:{title:string;say:string;rooms:string[]}[];
 /** second octet of this place's addresses: 10.<net>.<vlan>.0/24 */net:number;
 /** what the lab simplifies, said plainly */notes:string[];
};
export type Stage={id:StageId;title:string;say:string;/** room ids or 'dc' to look at */look?:string[]};
