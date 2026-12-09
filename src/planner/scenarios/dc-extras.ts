/* Data-center scenarios layered on the leaf/spine planner: the EVPN/VXLAN overlay, and the AI/GPU pod.

   Both take the fabric `planDataCenter` already builds (racks, leaves, spines, border leaves, OOB, A/B power, BGP
   underlay) and add what the scenario is actually about, so the how-to guides teach the overlay and the back-end
   fabric rather than re-teaching a Clos. */
import type {Board,Device} from '../../board.ts';
import type {Check} from '../verify.ts';
import type {Draft} from '../campus.ts';
import type {PlanRequest} from '../types.ts';

type Built=Draft&{extra:(b:Board)=>Check[]};
type EosX={vxlan?:{src?:string;udp?:number;vlanVni:Record<string,number>;vrfVni:Record<string,number>;flood?:string[]};evpn?:{peers:string[];macvrf:Record<string,{rd?:string;rt?:string[]}>}};
const L2VNI=(vlan:number)=>10000+vlan, L3VNI_PROD=50001;

/** Add the EVPN/VXLAN overlay to the built fabric: VTEP loopbacks, VNIs per tenant VLAN, EVPN peerings, anycast
    gateways. The underlay (eBGP + ECMP) is what the fabric already runs; the overlay rides on the loopbacks. */
export function evpnOverlay(d:Built,req:PlanRequest):Built{
 const k=d.k,b=k.b;
 const leaves=b.devices.filter(x=>/^leaf-\d+$/.test(x.name)||/^rsw/.test(x.name));
 const borders=b.devices.filter(x=>/^border-leaf-/.test(x.name));
 const vteps=[...leaves,...borders];
 if(!vteps.length)return d;
 const loopIps=new Map<string,string>();
 vteps.forEach((x,i)=>loopIps.set(x.id,`10.255.1.${i+1}`));
 const tenantVlan=100,tenantName='PROD';
 for(const x of vteps){
  const n=k.net(x.id);
  n.loopbacks={...n.loopbacks,'1':{ip:loopIps.get(x.id)!,mask:'255.255.255.255'}};
  const peers=vteps.filter(y=>y.id!==x.id).map(y=>loopIps.get(y.id)!);
  // the VTEP: one L2VNI for the stretched tenant VLAN, one L3VNI for the tenant VRF, EVPN to every other VTEP
  (n as unknown as {eos?:EosX}).eos={...(n as unknown as {eos?:EosX}).eos,
   vxlan:{src:'Loopback1',udp:4789,vlanVni:{[String(tenantVlan)]:L2VNI(tenantVlan)},vrfVni:{[tenantName]:L3VNI_PROD},flood:peers},
   evpn:{peers,macvrf:{[String(tenantVlan)]:{rd:`${loopIps.get(x.id)}:${L2VNI(tenantVlan)}`,rt:[`${L2VNI(tenantVlan)}:${L2VNI(tenantVlan)}`]}}}};
  if(!/^border-leaf-/.test(x.name)){
   // anycast gateway: the same SVI address and MAC on every leaf, so a server keeps its gateway when it moves
   n.vlans={...n.vlans,[String(tenantVlan)]:'PROD-STRETCH'};
   n.svis={...n.svis,[String(tenantVlan)]:{ip:'10.100.0.1',mask:'255.255.255.0',description:'anycast gateway (PROD stretch)'}};
  }
  // the overlay adds 50 bytes: the underlay has to carry 1550-byte frames or VXLAN silently drops
  // AUDIT A213: 9216 is the NX-OS jumbo/system MTU, 9214 the Arista EOS maximum
  const jumbo=/^(nexus|n9k|n3k)/i.test(String(x.modelKey??x.reference??''))?9216:9214;
  for(const [port,ifc] of Object.entries(n.ifaces??{}))if(ifc.routed)ifc.mtu=jumbo,void port;
 }
 k.item('VXLAN / EVPN overlay','other',{},1,`One stretched tenant VLAN ${tenantVlan} (L2VNI ${L2VNI(tenantVlan)}) and tenant VRF ${tenantName} (L3VNI ${L3VNI_PROD}) across ${vteps.length} VTEPs.`);
 d.title='Data center leaf–spine with EVPN/VXLAN';
 d.summary=`${leaves.length} leaves and ${borders.length||1} border leaf over an eBGP underlay, with an EVPN control plane and VXLAN tunnels between loopbacks: VLAN ${tenantVlan} stretches to every rack and tenant ${tenantName} routes in its own VRF. ${d.summary}`;
 d.topology=`Leaf/spine underlay + EVPN/VXLAN overlay · ${d.topology}`;
 d.rationale.push(
  `The overlay rides on Loopback1 on every leaf (the VTEP address): the underlay only has to reach those /32s, which eBGP already does with equal-cost paths through every spine.`,
  `VLAN ${tenantVlan} is mapped to L2VNI ${L2VNI(tenantVlan)}, so a server in rack 1 and a server in rack 4 share a subnet without a single VLAN crossing the fabric — the frame travels inside a VXLAN tunnel between the two leaves.`,
  `Every leaf answers on 10.100.0.1 for that subnet (an anycast gateway), so a machine keeps its default gateway when it moves rack.`,
  `Underlay interfaces carry a jumbo MTU (9216 on NX-OS, 9214 on Arista EOS): VXLAN adds 50 bytes, and an underlay at 1500 drops full-size tenant frames with no error anyone sees.`);
 d.config.push(`EVPN/VXLAN per leaf: interface Loopback1 (VTEP) → interface Vxlan1, vxlan source-interface Loopback1, vxlan vlan ${tenantVlan} vni ${L2VNI(tenantVlan)}, vxlan vrf ${tenantName} vni ${L3VNI_PROD} → router bgp, address-family evpn, neighbour each remote VTEP.`);
 d.warnings.push('EVPN here is the EOS/NX-OS rendering; Junos EVPN is partial in this lab, and multi-site EVPN (DCI between two fabrics) is not simulated.');
 return d;
}

/** The AI/GPU pod: GPU racks on a lossless back-end fabric, plus the front-end and out-of-band networks. */
export function aiPod(d:Built,req:PlanRequest):Built{
 const k=d.k,b=k.b;
 const leaves=b.devices.filter(x=>/^leaf-\d+$/.test(x.name)||/^rsw/.test(x.name));
 const servers=b.devices.filter(x=>x.kind==='server'&&!/NMS/.test(x.name));
 // lossless Ethernet on every fabric switch: PFC on priority 3 and ECN marking before the buffer fills
 for(const x of [...leaves,...b.devices.filter(y=>/^fsw|^spine-/.test(y.name))]){
  const n=k.net(x.id) as unknown as {qos?:{pfc?:number[];ecn?:{minKB:number;maxKB:number}}};
  n.qos={pfc:[3],ecn:{minKB:100,maxKB:400}};
 }
 d.title='AI / GPU pod';
 d.summary=`${servers.length} GPU hosts on a lossless back-end fabric (PFC priority 3, ECN 100–400 KB) with the front-end network and out-of-band management beside it. ${d.summary}`;
 d.topology=`AI pod: GPU hosts → back-end leaves → spines (RoCE, lossless) · ${d.topology}`;
 d.rationale.push(
  'The back-end fabric carries RDMA (RoCEv2) traffic for collective operations: it is lossless, so a congested port sends a PFC pause instead of dropping, and ECN marks packets before the buffer fills so the senders slow down.',
  'Priority 3 is the no-drop class; everything else keeps normal drop behaviour, so a storm in one class cannot stop management traffic.',
  'Every host reaches every spine with equal cost, which is what makes an all-reduce finish in a predictable time: the flows hash across all the uplinks.');
 d.config.push('Lossless fabric per switch: priority-flow-control priority 3 no-drop, ECN marking 100–400 KB on the fabric queues, and DSCP 26 for RDMA traffic.');
 d.warnings.push('In-network reduction (SHARP) and an InfiniBand subnet manager are not simulated: this pod is the Ethernet (RoCE) rendering.');
 if(req.budget!=='high')d.warnings.push('An AI pod is normally specified at the top of the range: pick the High budget for the faster rack switch and uplinks.');
 return d;
}
export const _models=(b:Board):Device[]=>b.devices; // (kept for tests that assert catalog-only models)
