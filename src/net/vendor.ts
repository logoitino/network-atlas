/* Host vendor of a device (by model and CLI flavour) and the vendors' IEEE OUIs. Shared by port detail (burned-in MACs,
   CDP) and link realism (vendor-coded optics). */
import type {Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
/** Vendor OUIs for burned-in addresses (public IEEE registry assignments). */
export const OUI:Record<string,string>={cisco:'00:2a:6a',arista:'28:99:3a',juniper:'3c:61:04',aruba:'88:3a:30',fortinet:'00:09:0f',paloalto:'00:1b:17',dell:'f8:bc:12',ubiquiti:'74:83:c2',meraki:'0c:8d:db',nvidia:'04:3f:72',meta:'b4:db:91',intel:'a4:bf:01',hp:'00:17:a4',apple:'f0:18:98',generic:'00:50:56'};
export function vendorOf(d:Device):keyof typeof OUI{const m=String(d.reference??d.modelKey??'').toLowerCase(),f=String(flavorOf(d));
 if(/^(c9|c8|c1|isr|asr|n9k|nexus|cw9|cp-|catalyst|ie-|fpr|ftd|asa|ncs)/.test(m)||f==='ios'||f==='nxos'||f==='ftd'||f==='asa')return 'cisco';
 if(f==='eos'||/arista|^dcs-|^7\d{3}/.test(m))return 'arista';if(f==='junos'||/^(ex|qfx|mx|srx)/.test(m))return 'juniper';if(f==='aoscx'||f==='aruba'||/^(cx|ap-|aruba)/.test(m))return 'aruba';
 if(/fortigate|^fg|^fs-|^fap/.test(m)||f==='fortios')return 'fortinet';if(/^pa-/.test(m)||f==='panos')return 'paloalto';if(/^ms\d|^mx\d|^mr\d|meraki/.test(m))return 'meraki';
 if(/^(u[67]|usw|udm|ucg|unifi)/.test(m)||f==='unifi')return 'ubiquiti';if(/^sn\d|spectrum|nvue|cumulus/.test(m)||f==='nvue'||f==='cumulus')return 'nvidia';if(/wedge|minipack|backpack/.test(m)||f==='fboss')return 'meta';
 if(/^r\d{3}|optiplex|precision|poweredge|latitude/.test(m))return 'dell';if(d.kind==='server'||d.kind==='workstation')return 'intel';return 'generic';}
