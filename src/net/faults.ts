/* Failure catalogue + injection. Each cause: layer, symptoms, per-vendor detection commands, root cause, fix, the log
   line the device raises, and how it is injected. Injection changes the board the same way the real fault would
   (cable damage, wrong config, power, temperature) or sets an engine flag the forwarding code honours; `clearFault`
   restores the exact objects it touched. Pure. */
import type {Board,Cable,Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {flavorOf,cliName} from '../cli/common.ts';
import {realPortName} from '../references.ts';
import {psuBays} from '../hardware.ts';
import {stpPrioritySet,stpCfgLines,junosVstp} from './stpSet.ts';
import {stpPriority} from './topology.ts';

export type FaultTarget={device?:string;port?:string;cable?:string;rack?:string};
export type ActiveFault={/** Failure-lab "mystery" mode: doctor/advisor show symptoms only until revealed */hidden?:boolean;id:string;cause:Cause;target:FaultTarget;snap:{devices:Record<string,Device|null>;cables:Record<string,Cable|null>}};
export type Cause='dirty-connector'|'bend-radius'|'mpo-polarity'|'wavelength-mismatch'|'mtu-blackhole'|'duplex-mismatch'|'speed-mismatch'|'fec-mismatch'
 |'stp-loop'|'stp-root-access'|'unidirectional'|'duplicate-ip'|'dhcp-exhaustion'|'rogue-dhcp'|'cam-overflow'|'asymmetric-routing'|'nat-exhaustion'
 |'ospf-mtu'|'bgp-flap'|'ecmp-polarization'|'microburst'|'pfc-storm'|'wifi-interference'|'dns-misconfig'|'ntp-drift'|'poe-overload'|'thermal'|'psu-loss'|'feed-loss';
type Vendor='ios'|'nxos'|'eos'|'junos'|'aruba'|'fortios'|'panos'|'linux'|'windows';
export type CatalogEntry={cause:Cause;layer:1|2|3|4|7|0;title:string;needs:'cable'|'device'|'port'|'rack';symptoms:string[];detect:Partial<Record<Vendor,string[]>>;
 /** Commands that real gear has but the lab CLI does not run yet: shown as "on real gear", never as something to type here. */realGear?:Partial<Record<Vendor,string[]>>;rootCause:string;fix:string;
 log:(name:string,port?:string)=>string;inject:(b:Board,t:FaultTarget,M:Mut)=>void;
 /** A configuration fault the learner can see and take back by hand: the line(s) that undo it on the target (the Doctor's fault fix
     names them), and when the board no longer has it (undone by hand, so the fault card goes; B3). */
 undo?:(b:Board,t:FaultTarget)=>{label:string;cli:{device:string;lines:string[]}[]}|undefined;gone?:(b:Board,t:FaultTarget)=>boolean};
type Mut={dev:(id:string)=>Device;cab:(id:string)=>Cable;board:Board};

const ifc=(d:Device,p:string)=>{d.net??={} as NonNullable<Device['net']>;d.net.ifaces??={};return (d.net.ifaces[p]??={}) as Record<string,unknown>;};
const firstPort=(b:Board,d:string)=>{const c=b.cables.find(x=>x.a.device===d||x.b.device===d);return c?(c.a.device===d?c.a.port:c.b.port):undefined;};
const hostsOf=(b:Board)=>b.devices.filter(d=>['workstation','server','phone'].includes(d.kind));
const limits=(d:Device)=>{d.net??={} as NonNullable<Device['net']>;return ((d.net as {limits?:Record<string,unknown>}).limits??=({} as Record<string,unknown>));};

export const FAULT_CATALOG:CatalogEntry[]=[
 {cause:'dirty-connector',layer:1,title:'Dirty or damaged fibre connector',needs:'cable',symptoms:['input CRC errors climbing on both ends','link flaps (up/down every few seconds)','Rx power low warning / alarm in the optic DOM'],
  detect:{ios:['show interfaces <if> | include CRC|flap','show interfaces <if> transceiver detail'],nxos:['show interface <if> counters errors','show interface <if> transceiver details'],junos:['show interfaces diagnostics optics <if>','show interfaces <if> extensive | match "CRC|flap"'],eos:['show interfaces <if> counters errors','show interfaces <if> transceiver'],aruba:['show interface <if> transceiver detail']},
  rootCause:'Dust or a scratched ferrule adds 1–3 dB of loss per mated pair; the receiver drops below sensitivity margin, bit errors appear as CRC errors and the PCS loses lock (flaps).',fix:'Inspect with a fibre scope, clean both ends (one-click cleaner / lint-free wipe + IPA), re-measure Rx power; replace the patch cord if scratched.',
  log:(n,p)=>`%SFF8472-5-THRESHOLD_VIOLATION: ${p??''}: Rx power low warning (${n})`,inject:(b,t,M)=>{const c=M.cab(t.cable!);(c as unknown as {damage?:unknown}).damage={lossDb:2};}},
 {cause:'bend-radius',layer:1,title:'Fibre bent tighter than its minimum bend radius',needs:'cable',symptoms:['Rx power several dB low','CRC errors / flaps, often only when a door or tray is moved','multimode worse than single-mode'],
  detect:{ios:['show interfaces <if> transceiver detail'],nxos:['show interface <if> transceiver details'],junos:['show interfaces diagnostics optics <if>']},
  rootCause:'Light escapes the core at tight bends (macro-bend loss); multimode at 850 nm loses most.',fix:'Re-route the fibre with ≥ 10× cable-diameter radius (bend-insensitive fibre: 7.5 mm), use radius guides in trays and doors.',
  log:(n,p)=>`%SFF8472-5-THRESHOLD_VIOLATION: ${p??''}: Rx power low alarm (${n})`,inject:(b,t,M)=>{(M.cab(t.cable!) as unknown as {damage?:unknown}).damage={bend:true,lossDb:0.5};}},
 {cause:'mpo-polarity',layer:1,title:'Wrong polarity (Tx↔Tx) — MPO type A/B or duplex LC not crossed',needs:'cable',symptoms:['link down, no light received on either end','Rx power −40 dBm (LOS) while Tx is normal'],
  detect:{ios:['show interfaces <if> transceiver detail (Rx −40 dBm)'],nxos:['show interface <if> transceiver details'],junos:['show interfaces diagnostics optics <if>']},
  rootCause:'Each end’s transmitter must land on the other end’s receiver. A Type-A MPO trunk between two Type-A cassettes, or an uncrossed LC duplex, connects Tx to Tx.',fix:'Use a Type-B trunk (or flip the cassette / use an A-to-B cord); for duplex LC swap the A/B legs at one end.',
  log:(n,p)=>`%LINK-3-UPDOWN: Interface ${p??''}, changed state to down (Rx loss of signal) on ${n}`,inject:()=>{}},
 {cause:'wavelength-mismatch',layer:1,title:'Optics with different wavelengths / types on each end',needs:'cable',symptoms:['link down, light present but no PCS lock','one end 850 nm SR, the other 1310 nm LR'],
  detect:{ios:['show interfaces <if> transceiver','show inventory'],nxos:['show interface <if> transceiver'],junos:['show chassis pic fpc-slot 0 pic-slot 0']},
  rootCause:'SR (850 nm, multimode) and LR (1310 nm, single-mode) optics cannot talk; neither can 10G-SR and 25G-SR or 100G-SR4 and CWDM4.',fix:'Fit matching optics on both ends (same standard and wavelength) and the matching fibre type.',
  /* both optics are supported, they just cannot lock to each other: the switch logs a plain link down (no transceiver message; an
     unsupported optic is a different fault — optlink.ts unsupportedOpticLog). The canonical line is rendered per vendor by events.ts. */
  log:(_n,p)=>`%LINK-3-UPDOWN: Interface ${p??''}, changed state to down`,inject:()=>{}},
 {cause:'mtu-blackhole',layer:3,title:'MTU black hole (PMTUD blocked)',needs:'device',symptoms:['ping works, small pages load, large downloads / SSH sessions / VPNs stall','DF-set pings above the path MTU time out instead of "fragmentation needed"'],
  detect:{ios:['ping <dst> size 1500 df-bit','show ip interface <if> | include MTU'],linux:['ping -M do -s 1472 <dst>','tracepath <dst>'],windows:['ping -f -l 1472 <dst>'],junos:['ping <dst> size 1472 do-not-fragment']},
  rootCause:'A link with a smaller MTU (tunnel, PPPoE, mis-set interface) needs ICMP "fragmentation needed" to reach the sender; an ACL/firewall dropping all ICMP silently discards those, so TCP never lowers its segment size.',fix:'Permit ICMP type 3 code 4 everywhere, or clamp TCP MSS on the low-MTU link (ip tcp adjust-mss 1360), or fix the MTU mismatch.',
  log:(n)=>`%FW-6-DROP_PKT: ${n} dropping ICMP unreachable (frag needed) — PMTUD blocked`,inject:(b,t,M)=>{const d=M.dev(t.device!);for(const [p,c] of Object.entries(d.net?.ifaces??{}))if((c as {ip?:string}).ip)ifc(d,p).mtu=1400;}},
 {cause:'duplex-mismatch',layer:1,title:'Duplex mismatch',needs:'port',symptoms:['link up, throughput a few % of line rate','late collisions on the half-duplex end, CRC/runts on the full-duplex end'],
  detect:{ios:['show interfaces <if> | include duplex|collision|CRC'],nxos:['show interface <if>'],junos:['show interfaces <if> extensive'],linux:['ethtool <nic>']},
  rootCause:'One end hard-set to 100/1000 full, the other on auto: auto-negotiation fails and the auto end falls back to half duplex.',fix:'Set both ends to auto (or hard-set both identically).',
  log:(n,p)=>`%CDP-4-DUPLEX_MISMATCH: duplex mismatch discovered on ${p??''} (${n})`,inject:(b,t,M)=>{const d=M.dev(t.device!);const c=ifc(d,t.port??firstPort(b,d.id)!);c.speed='1000';c.duplex='full';}},
 {cause:'speed-mismatch',layer:1,title:'Speed mismatch on fixed-speed optics',needs:'port',symptoms:['link down / notconnect','both optics present with light'],
  detect:{ios:['show interfaces <if> status'],nxos:['show interface <if> brief']},rootCause:'Optics do not auto-negotiate: a 25G port forced to 10G cannot link with a 25G peer.',fix:'Set the same speed on both ends (or auto on both).',
  log:(n,p)=>`%LINK-3-UPDOWN: ${p??''} down — speed mismatch (${n})`,inject:(b,t,M)=>{const d=M.dev(t.device!);ifc(d,t.port??firstPort(b,d.id)!).speed='10000';}},
 {cause:'fec-mismatch',layer:1,title:'FEC mismatch (25G/100G)',needs:'port',symptoms:['link down with light on both ends'],detect:{ios:['show interfaces <if> | include FEC'],nxos:['show interface <if> fec'],eos:['show interfaces <if> error-correction']},
  rootCause:'RS-FEC vs FC-FEC (or off) on the two ends: the PCS cannot lock.',fix:'Match FEC on both ends (RS-FEC for 25G SR / 100G).',log:(n,p)=>`%ETHPORT-5-IF_DOWN_LINK_FAILURE: ${p??''} FEC mismatch (${n})`,inject:(b,t,M)=>{const d=M.dev(t.device!);ifc(d,t.port??firstPort(b,d.id)!).fec='fc';}},
 {cause:'stp-loop',layer:2,title:'Layer 2 loop / broadcast storm (spanning tree disabled)',needs:'device',symptoms:['every host loses connectivity at once','switch CPU 100 %, port LEDs flash in unison','MAC address flapping logs'],
  detect:{ios:['show spanning-tree summary','show mac address-table notification mac-move','show interfaces counters | include broadcast'],nxos:['show spanning-tree','show mac address-table notification mac-move'],junos:['show spanning-tree interface','show ethernet-switching mac-learning-log']},
  rootCause:'Redundant switch links without spanning tree forward broadcasts in a circle forever.',fix:'Re-enable spanning tree (rapid-pvst/MST), add storm-control and BPDU guard on edge ports.',
  log:(n)=>`%SW_MATM-4-MACFLAP_NOTIF: Host flapping between ports on ${n}`,inject:(b,t,M)=>{for(const s of b.devices.filter(x=>x.kind==='switch')){const d=M.dev(s.id);d.net??={} as NonNullable<Device['net']>;d.net.stp={...(d.net.stp??{}),disabledVlans:Array.from({length:4094},(_,i)=>i+1)} as never;}}},
 {cause:'stp-root-access',layer:2,title:'Spanning-tree root bridge on an access switch',needs:'device',symptoms:['inter-switch traffic takes a detour through an access switch','uplinks idle while an access link is saturated'],
  detect:{ios:['show spanning-tree root','show spanning-tree vlan <n>','show running-config | include spanning-tree'],nxos:['show spanning-tree root'],junos:['show spanning-tree bridge']},
  rootCause:'Lowest bridge ID wins: an access switch configured with priority 0, the lowest there is, becomes root. Nothing set on the core can go below 0, so root primary there cannot win until that line is removed.',
  fix:'Remove the priority line from the access switch (IOS: no spanning-tree vlan 1-4094 priority), then pin root primary/secondary on the core/distribution pair; root guard on the access uplinks stops it happening again.',
  /* B3: injected as the line someone typed (stpSet: what that line stores in this OS), so it shows in the running-config and the
     learner can find and remove it; before, a hidden switch-wide priority 0 that no fix could beat or see */
  log:(n)=>`%SPANTREE-2-ROOTGUARD_BLOCK/SPANTREE-6-ROOTCHANGE: new root ${n}`,inject:(b,t,M)=>{const d=M.dev(t.device!);const r=stpPrioritySet(d,0,{vstp:junosVstp(b)||undefined}) /* a VSTP design gets VSTP lines (checker round 1) */;if(r){d.net=r.net;return;}d.net??={} as NonNullable<Device['net']>;d.net.stp={...(d.net.stp??{}),priority:0} as never;},
  undo:(b,t)=>{const d=b.devices.find(x=>x.id===t.device),r=d&&stpPrioritySet(d,undefined);if(!d||!r)return undefined;return {label:`${r.lines.map(l=>l.trim()).join(' › ')} on ${d.name}`,cli:r.gui?[]:[{device:d.id,lines:stpCfgLines(d,r.lines)}]};},
  gone:(b,t)=>{const d=b.devices.find(x=>x.id===t.device);return !d||![1,...Object.keys(d.net?.vlans??{}).map(Number)].some(v=>stpPriority(d,v,undefined,b).prio===0);}},
 {cause:'unidirectional',layer:1,title:'Unidirectional link (one fibre strand broken)',needs:'cable',symptoms:['one end shows up/up, the other down — or both up but traffic one way','spanning tree may unblock the port → loop'],
  detect:{ios:['show udld neighbors','show interfaces <if> transceiver'],nxos:['show udld neighbors'],junos:['show oam ethernet link-fault-management']},
  rootCause:'A broken Tx strand: the far end never hears our frames (including BPDUs).',fix:'Replace the fiber. On real gear also run UDLD aggressive (or LFM) so a one-way link err-disables instead of looping (UDLD is not simulated in this lab yet).',
  log:(n,p)=>`%UDLD-4-UDLD_PORT_DISABLED: UDLD disabled interface ${p??''}, unidirectional link detected (${n})`,inject:()=>{}},
 {cause:'duplicate-ip',layer:3,title:'Duplicate IP address',needs:'device',symptoms:['intermittent loss for two hosts','ARP entry for the address keeps changing MAC'],
  detect:{ios:['show ip arp <ip>','show logging | include DUPADDR'],windows:['arp -a','ipconfig /all (Duplicate)'],linux:['arping -D <ip>']},
  rootCause:'Two devices answer ARP for the same address; traffic goes to whichever replied last.',fix:'Give one device a free address (DHCP reservation / exclusion for static hosts).',
  log:(n)=>`%IP-4-DUPADDR: Duplicate address on ${n}`,inject:(b,t,M)=>{const d=M.dev(t.device!);const o=hostsOf(b).find(x=>x.id!==d.id&&(x.net?.host?.ip??x.net?.lease?.ip));const ip=o?.net?.host?.ip??o?.net?.lease?.ip;if(!ip)return;const m=o!.net?.host?.mask??o!.net?.lease?.mask??'255.255.255.0',g=o!.net?.host?.gateway??o!.net?.lease?.gateway;d.net={...(d.net??{}),host:{mode:'static',ip,mask:m,...(g?{gateway:g}:{})}} as never;}},
 {cause:'dhcp-exhaustion',layer:7,title:'DHCP pool exhausted',needs:'device',symptoms:['new devices get 169.254.x.x (APIPA) / no address','existing leases keep working until they expire'],
  detect:{ios:['show ip dhcp pool','show ip dhcp binding','show ip dhcp conflict'],fortios:['execute dhcp lease-list'],junos:['show dhcp server binding'],windows:['ipconfig /all (169.254)']},
  rootCause:'Every address in the scope is leased or excluded (too small a subnet, long leases, or a DHCP starvation attack).',fix:'Enlarge the scope/subnet, shorten the lease time (lease 0 8 in the pool) and clear stale leases. On real gear also rate-limit DHCP with DHCP snooping against starvation (not simulated in this lab yet).',
  log:(n)=>`%DHCPD-4-PING_CONFLICT / DHCPD: pool exhausted on ${n}`,inject:(b,t,M)=>{const d=M.dev(t.device!);for(const p of d.net?.dhcpPools??[]){const pr=p.network.split('.').map(Number);p.excluded=[`${pr.slice(0,3).join('.')}.1-${pr.slice(0,3).join('.')}.254`];}}},
 {cause:'rogue-dhcp',layer:7,title:'Rogue DHCP server',needs:'device',symptoms:['some hosts get a wrong gateway / DNS and cannot leave the subnet','ipconfig shows an unexpected DHCP server'],
  detect:{windows:['ipconfig /all (DHCP Server)'],linux:['nmap --script broadcast-dhcp-discover'],ios:['show ip dhcp snooping statistics','show ip dhcp snooping binding']},
  rootCause:'A consumer router or misconfigured host answers DISCOVERs faster than the real server.',fix:'Find the rogue server: its MAC in show mac address-table gives the port — shut that port and remove the device. On real gear also enable DHCP snooping (trust only uplinks and the real server) so it cannot happen again (not simulated in this lab yet).',
  log:(n)=>`%DHCP_SNOOPING-5-DHCP_SNOOPING_UNTRUSTED_PORT: DHCP OFFER from untrusted ${n}`,inject:()=>{}},
 {cause:'cam-overflow',layer:2,title:'MAC / ARP table overflow (MAC flooding)',needs:'device',symptoms:['switch floods unicast like a hub','every host sees other hosts’ traffic; performance drops'],
  detect:{ios:['show mac address-table count','show mac address-table'],nxos:['show mac address-table count'],junos:['show ethernet-switching table summary']},
  rootCause:'The table is full (attack tool, loop, or a design beyond the switch’s MAC capacity), so new addresses are not learned and their frames are flooded.',fix:'Port security / MAC limits on edge ports, fix loops, or use a switch with a larger table.',
  log:(n)=>`%SW_MATM-4-MACTABLE_FULL: MAC address table is full on ${n}`,inject:(b,t,M)=>{limits(M.dev(t.device!)).macTable=2;}},
 {cause:'asymmetric-routing',layer:4,title:'Asymmetric routing through a stateful firewall',needs:'device',symptoms:['TCP connects (SYN out) but replies are dropped','pings one way only; firewall logs "no session / TCP out of state"'],
  detect:{fortios:['diagnose sys session list','diagnose debug flow'],panos:['show session all','show counter global filter delta yes | match flow_tcp_non_syn'],ios:['show policy-firewall sessions'],linux:['traceroute (out) vs traceroute from the far end (back)']},
  rootCause:'The outbound path bypasses the firewall (or crosses the other cluster member), so the return traffic arrives without a session.',fix:'Make routing symmetric (same firewall both ways), use an HA cluster with session sync, or route via the firewall for both directions.',
  log:(n)=>`%ASA-6-106015: Deny TCP (no connection) on ${n}`,inject:()=>{}},
 {cause:'nat-exhaustion',layer:4,title:'NAT/PAT port exhaustion',needs:'device',symptoms:['new connections fail while existing ones work','"%NAT pool exhausted" / "no translation" counters'],
  detect:{ios:['show ip nat statistics','show ip nat translations total'],fortios:['diagnose sys session stat'],panos:['show running nat-policy','show counter global | match nat']},
  rootCause:'One public address offers ~64 k ports per protocol and destination; many hosts with many connections (or a scan) use them all.',fix:'Add public addresses to the NAT pool, shorten timeouts, find the host opening thousands of sessions.',
  log:(n)=>`%IOSXE-6-PLATFORM: NAT pool exhausted on ${n} (PAT ports)`,inject:()=>{}},
 {cause:'ospf-mtu',layer:3,title:'OSPF adjacency stuck in EXSTART (MTU mismatch)',needs:'port',symptoms:['neighbour shows EXSTART/EXCHANGE, never FULL','routes from that side missing'],
  detect:{ios:['show ip ospf neighbor','debug ip ospf adj'],nxos:['show ip ospf neighbors'],junos:['show ospf neighbor extensive'],eos:['show ip ospf neighbor']},
  rootCause:'DBD packets carry the interface MTU; a neighbour with a larger MTU than ours rejects them.',fix:'Set the same IP MTU on both ends (or ip ospf mtu-ignore as a workaround).',
  log:(n,p)=>`%OSPF-5-ADJCHG: Process 1, Nbr on ${p??''} from EXSTART to DOWN, Neighbor Down: Too many retransmissions — MTU mismatch (${n})`,inject:(b,t,M)=>{const d=M.dev(t.device!);const v=/^vlan(\d+)$/i.exec(t.port??'')?.[1];if(v&&d.net?.svis?.[v]){(d.net.svis[v] as {mtu?:number}).mtu=1400;return;}const p=t.port??Object.keys(d.net?.ifaces??{}).find(k=>(d.net!.ifaces![k] as {ip?:string}).ip);if(p)ifc(d,p).mtu=1400;}},
 {cause:'bgp-flap',layer:3,title:'BGP session flapping',needs:'device',symptoms:['routes appear and disappear every few seconds/minutes','%BGP-5-ADJCHANGE neighbor Up/Down in the log'],
  detect:{ios:['show bgp summary','show logging | include ADJCHANGE'],nxos:['show bgp sessions'],junos:['show bgp neighbor | match "Flap|State"'],eos:['show ip bgp summary']},
  rootCause:'Hold-timer expiry (keepalives lost to a congested/unstable link, CPU starvation), MTU issues on large updates, or max-prefix limits.',fix:'Fix the underlying link loss, protect control-plane traffic (CoPP), match timers, raise max-prefix, enable BFD + dampening.',
  log:(n)=>`%BGP-5-ADJCHANGE: neighbor Down Hold timer expired / Up (flapping) on ${n}`,inject:()=>{}},
 {cause:'ecmp-polarization',layer:3,title:'ECMP hash polarization',needs:'device',symptoms:['some equal-cost links saturated, others nearly idle','drops at moderate average utilisation'],
  detect:{ios:['show ip cef exact-route <src> <dst>','show interfaces counters'],nxos:['show routing hash <src> <dst>'],eos:['show load-balance destination']},
  rootCause:'Every tier hashes the same fields with the same seed, so the subset of flows a switch receives all hash to the same next hop again.',fix:'Use a different hash seed/universal-id per device (ip cef load-sharing algorithm universal <id>), include L4 ports in the hash.',
  log:(n)=>`ECMP: uneven member utilisation on ${n}`,inject:()=>{}},
 {cause:'microburst',layer:2,title:'Microbursts / buffer exhaustion on a shallow-buffer switch',needs:'device',symptoms:['output drops while average utilisation is only ~30 %','TCP retransmits, application latency spikes'],
  detect:{ios:['show interfaces <if> | include output drops','show platform hardware qfp active statistics drop'],nxos:['show queuing interface <if>','show hardware internal buffer info pkt-stats'],eos:['show queue-monitor length']},
  rootCause:'Many senders converge on one port within microseconds (incast); the few MB of shared buffer overflow long before the 1-second average looks busy.',fix:'Deep-buffer switch for incast-heavy tiers, QoS/buffer tuning, ECN, spread traffic (more uplinks).',
  log:(n)=>`%QOS-4-OUTPUT_DROPS: tail drops on ${n} at low average utilisation`,inject:()=>{}},
 {cause:'pfc-storm',layer:2,title:'PFC pause storm / deadlock',needs:'device',symptoms:['RoCE jobs hang','pause frames counted continuously on many ports','no drops but no progress'],
  detect:{nxos:['show interface priority-flow-control','show queuing pfc-queue'],eos:['show priority-flow-control counters'],linux:['ethtool -S <nic> | grep pause']},
  rootCause:'A NIC or port that stops draining sends pause frames forever; pauses propagate hop by hop (head-of-line blocking) until the whole lossless class stops.',fix:'Enable the PFC watchdog (it drops/disables the stuck queue), fix the faulty NIC, keep ECN thresholds below PFC thresholds.',
  log:(n)=>`%PFCWD-2-STORM_DETECTED: PFC storm detected on ${n}`,inject:()=>{}},
 {cause:'wifi-interference',layer:1,title:'Wi-Fi co-channel interference / airtime saturation',needs:'device',symptoms:['slow Wi-Fi, high latency/jitter, retries','clients connected with good signal but low throughput'],
  detect:{ios:['show ap dot11 5ghz summary','show ap auto-rf dot11 5ghz'],linux:['iw dev wlan0 station dump','iw dev wlan0 survey dump']},
  rootCause:'Neighbouring APs (or a microwave/radar) on the same channel share airtime; retries and contention eat capacity.',fix:'Re-plan channels (non-overlapping 5/6 GHz, 20/40 MHz in dense areas), lower power, disable 2.4 GHz where possible, add 6 GHz.',
  log:(n)=>`%DOT11-6-CO_CHANNEL: high co-channel utilisation on ${n}`,inject:()=>{}},
 {cause:'dns-misconfig',layer:7,title:'Wrong DNS server',needs:'device',symptoms:['ping 8.8.8.8 works, ping www.google.com fails','browsers show "server not found"'],
  detect:{windows:['ipconfig /all','nslookup www.google.com'],linux:['cat /etc/resolv.conf','dig www.google.com']},rootCause:'The host uses a DNS server that does not answer (typo, decommissioned, blocked).',fix:'Hand out the right DNS server in DHCP (or set it statically); allow UDP/TCP 53 to it.',
  log:(n)=>`DNS: queries from ${n} timing out`,inject:(b,t,M)=>{const d=M.dev(t.device!);d.net??={} as NonNullable<Device['net']>;if(d.net.host)d.net.host={...d.net.host,dns:'192.0.2.53'};if(d.net.lease)d.net.lease={...d.net.lease,dns:'192.0.2.53'};}},
 {cause:'ntp-drift',layer:7,title:'Clock drift (no NTP)',needs:'device',symptoms:['HTTPS / TLS fails: certificate not yet valid / expired','logs from different devices cannot be correlated','Kerberos / AD logons fail (> 5 min skew)'],
  detect:{ios:['show clock detail','show ntp status'],linux:['timedatectl','chronyc tracking'],windows:['w32tm /query /status']},rootCause:'Without NTP the clock drifts (or resets after power loss) and time-based security checks fail.',fix:'Configure NTP to reliable servers on every device; protect it with authentication.',
  log:(n)=>`%NTP-4-PEERUNREACH / clock unsynchronised on ${n} (offset +7h)`,inject:()=>{}},
 {cause:'poe-overload',layer:1,title:'PoE budget exceeded',needs:'device',symptoms:['some phones/APs/cameras do not power up or reboot','%ILPOWER POWER_DENY logs'],
  detect:{ios:['show power inline'],nxos:['show environment power'],junos:['show poe interface'],aruba:['show power-over-ethernet brief']},rootCause:'Total PD draw exceeds the PSE budget (or a PSU failed and halved it).',fix:'Add/upgrade PSUs, set power inline priority, use LLDP-MED power negotiation, move PDs to another switch.',
  log:(n)=>`%ILPOWER-5-ILPOWER_POWER_DENY: inline power denied (budget) on ${n}`,inject:(b,t,M)=>{const d=M.dev(t.device!);limits(d).poe={standard:'at',budgetW:20};}},
 {cause:'thermal',layer:0,title:'Overheating (thermal throttling / shutdown)',needs:'device',symptoms:['fans at 100 %, forwarding slows or the device shuts down','%ENVMON temperature logs'],
  detect:{ios:['show environment temperature','show environment fan'],nxos:['show environment temperature'],junos:['show chassis environment']},rootCause:'Hot inlet air (failed CRAH, missing blanking panels, reversed airflow) or failed fans.',fix:'Restore cooling, fit blanking panels, match airflow direction to the aisle, replace fans.',
  log:(n)=>`%ENVMON-1-TEMP_CRITICAL: inlet temperature critical on ${n}`,inject:(b,t,M)=>{(M.dev(t.device!) as Device&{inletC?:number}).inletC=48;}},
 {cause:'psu-loss',layer:0,title:'PSU failure on a single-PSU device',needs:'device',symptoms:['device dark, all its links down'],detect:{ios:['show environment power'],nxos:['show environment power']},rootCause:'Only one PSU (or one feed) — no redundancy.',fix:'Replace the PSU; install a second PSU on the other feed.',
  log:(n)=>`%PLATFORM_ENV-1-PWR: power supply failed on ${n}`,inject:(b,t,M)=>{const d=M.dev(t.device!);d.psus=[false,false];}},
 {cause:'feed-loss',layer:0,title:'Power feed A lost in a rack',needs:'rack',symptoms:['single-PSU devices on feed A go dark','dual-PSU devices log "redundancy lost" and keep running'],
  detect:{ios:['show environment power'],linux:['ipmitool sdr type "Power Supply"']},rootCause:'A tripped breaker / PDU or UPS failure removes one feed; only devices with a PSU on the other feed survive.',fix:'Restore the feed; dual-cord every device across A and B feeds with each feed sized for the full load.',
  log:(n)=>`%PLATFORM_ENV-1-PWR: input power lost on PSU 1 (feed A) on ${n}`,inject:(b,t,M)=>{for(const d0 of b.devices.filter(x=>x.rack===t.rack)){const d=M.dev(d0.id);d.psus=[false,d0.psus?.[1]??false];}}},
];

/* Failure-lab commands: every `detect` command must run in this lab's CLI for that vendor (tests/faults-commands.test.ts).
   Real commands the lab does not implement yet move to `realGear`; equivalents the lab does run replace them in `detect`.
   When the CLI gains one (e.g. DHCP snooping), move it back — the test lists realGear commands that now run. */
const REWORD:Partial<Record<Cause,Partial<Record<Vendor,Record<string,string>>>>>={
 'dirty-connector':{nxos:{'show interface <if> counters errors':'show interface <if>'},eos:{'show interfaces <if> counters errors':'show interfaces counters errors','show interfaces <if> transceiver':'show interfaces transceiver'}},
 'wavelength-mismatch':{junos:{'show chassis pic fpc-slot 0 pic-slot 0':'show chassis hardware'}},
 'duplex-mismatch':{junos:{'show interfaces <if> extensive':'show interfaces <if>'}},
 'speed-mismatch':{nxos:{'show interface <if> brief':'show interface brief'}},
 'duplicate-ip':{ios:{'show ip arp <ip>':'show ip arp'},linux:{'arping -D <ip>':'ip neigh'}},
 'dhcp-exhaustion':{ios:{'show ip dhcp conflict':'show ip dhcp pool'}},
 'rogue-dhcp':{linux:{'nmap --script broadcast-dhcp-discover':'dhclient -v'}},
 'cam-overflow':{ios:{'show mac address-table count':'show mac address-table'},nxos:{'show mac address-table count':'show mac address-table'},junos:{'show ethernet-switching table summary':'show ethernet-switching table'}},
 'ospf-mtu':{junos:{'show ospf neighbor extensive':'show ospf neighbor'}},
 'bgp-flap':{nxos:{'show bgp sessions':'show bgp summary'}},
 'asymmetric-routing':{linux:{'traceroute (out) vs traceroute from the far end (back)':'tracepath <dst> (then the same from the far end back)'},panos:{'show counter global filter delta yes | match flow_tcp_non_syn':'show session all'},fortios:{'diagnose debug flow':'diagnose sniffer packet any'}},
 'nat-exhaustion':{ios:{'show ip nat translations total':'show ip nat statistics'},panos:{'show counter global | match nat':'show session all'},fortios:{'diagnose sys session stat':'get system session list'}},
};
/** Lab-runnable commands added where every real command moved to realGear (so each platform keeps something to type). */
const ADD:Partial<Record<Cause,Partial<Record<Vendor,string[]>>>>={
 'rogue-dhcp':{ios:['show ip dhcp binding','show mac address-table']},
 'mtu-blackhole':{junos:['show interfaces <if>']},
 'fec-mismatch':{nxos:['show interface <if>']},
 'unidirectional':{ios:['show interfaces <if>'],nxos:['show interface <if>']},
 'ecmp-polarization':{ios:['show ip route','show ip cef'],nxos:['show ip route'],eos:['show ip route']},
 'asymmetric-routing':{ios:['show ip route']},
 'wifi-interference':{ios:['show dot11 associations']},
 'pfc-storm':{nxos:['show interface <if>'],eos:['show interfaces counters errors'],linux:['ethtool <nic>']},
};
const REAL_GEAR:Partial<Record<Cause,Partial<Record<Vendor,string[]>>>>={
 'mtu-blackhole':{ios:['ping <dst> size 1500 df-bit'],junos:['ping <dst> size 1472 do-not-fragment']},
 'fec-mismatch':{nxos:['show interface <if> fec'],eos:['show interfaces <if> error-correction']},
 'stp-loop':{ios:['show mac address-table notification mac-move'],nxos:['show mac address-table notification mac-move'],junos:['show ethernet-switching mac-learning-log']}, /* Junos `show spanning-tree interface|bridge` run in the lab now (cli-vendors-2) */
 'unidirectional':{ios:['show udld neighbors'],nxos:['show udld neighbors'],junos:['show oam ethernet link-fault-management']},
 'rogue-dhcp':{ios:['show ip dhcp snooping statistics','show ip dhcp snooping binding']},
 'asymmetric-routing':{ios:['show policy-firewall sessions']},
 'ospf-mtu':{ios:['debug ip ospf adj']},
 'ecmp-polarization':{ios:['show ip cef exact-route <src> <dst>','show interfaces counters'],nxos:['show routing hash <src> <dst>'],eos:['show load-balance destination']},
 'microburst':{ios:['show platform hardware qfp active statistics drop'],nxos:['show queuing interface <if>','show hardware internal buffer info pkt-stats'],eos:['show queue-monitor length']},
 'pfc-storm':{nxos:['show interface priority-flow-control','show queuing pfc-queue'],eos:['show priority-flow-control counters'],linux:['ethtool -S <nic> | grep pause']},
 'wifi-interference':{ios:['show ap dot11 5ghz summary','show ap auto-rf dot11 5ghz'],linux:['iw dev wlan0 station dump','iw dev wlan0 survey dump']},
 'ntp-drift':{linux:['timedatectl','chronyc tracking']},
 'feed-loss':{linux:['ipmitool sdr type "Power Supply"']},
};
for(const e of FAULT_CATALOG){
 for(const [v,m] of Object.entries(REWORD[e.cause]??{}) as [Vendor,Record<string,string>][]){const l=e.detect[v];if(l)e.detect[v]=l.map(c=>m[c]??c);}
 for(const [v,list] of Object.entries(REAL_GEAR[e.cause]??{}) as [Vendor,string[]][]){const l=e.detect[v];if(!l)continue;const keep=l.filter(c=>!list.includes(c));
  (e.realGear??={})[v]=l.filter(c=>list.includes(c));if(keep.length)e.detect[v]=keep;else delete e.detect[v];}
 for(const [v,list] of Object.entries(ADD[e.cause]??{}) as [Vendor,string[]][])e.detect[v]=[...new Set([...(e.detect[v]??[]),...list])];
}
export const catalogEntry=(c:Cause)=>FAULT_CATALOG.find(x=>x.cause===c)!;

// ------------------------------------------------------------------ injection state on the board
export const faultsOf=(b:Board):ActiveFault[]=>((b as {netFaults?:ActiveFault[]}).netFaults)??[];
/** Is `cause` active on this device / cable (target matches any of the given ids)? */
/** The faults still in effect: a configuration fault the learner has undone by hand (`gone`) is over, even before anyone presses
    "Fix it" (B3 checker round 1: the Failure lab, the runtime's fault list, the Doctor and the path report all read this). */
export const liveFaults=(b:Board):ActiveFault[]=>faultsOf(b).filter(f=>!catalogEntry(f.cause)?.gone?.(b,f.target));
export function faultOn(b:Board,cause:Cause,...ids:(string|undefined)[]):boolean{return faultsOf(b).some(f=>f.cause===cause&&ids.some(id=>id&&(f.target.device===id||f.target.cable===id||f.target.rack===id)));}
export function injectFault(b:Board,cause:Cause,target:FaultTarget):Board{
 const e=catalogEntry(cause);if(!e)throw new Error(`unknown fault cause ${cause}`);
 const snapD:Record<string,Device|null>={},snapC:Record<string,Cable|null>={};const devs=new Map<string,Device>(),cabs=new Map<string,Cable>();
 const M:Mut={board:b,dev:id=>{let d=devs.get(id);if(!d){const o=b.devices.find(x=>x.id===id);if(!o)throw new Error(`no device ${id}`);snapD[id]=structuredClone(o);d=structuredClone(o);devs.set(id,d);}return d;},
  cab:id=>{let c=cabs.get(id);if(!c){const o=b.cables.find(x=>x.id===id);if(!o)throw new Error(`no cable ${id}`);snapC[id]=structuredClone(o);c=structuredClone(o);cabs.set(id,c);}return c;}};
 e.inject(b,target,M);
 const id=`${cause}:${target.device??target.cable??target.rack??''}:${faultsOf(b).length}`;
 return {...b,devices:b.devices.map(d=>devs.get(d.id)??d),cables:b.cables.map(c=>cabs.get(c.id)??c),netFaults:[...faultsOf(b),{id,cause,target,snap:{devices:snapD,cables:snapC}}]} as Board;}
/** Remove one fault (by id or cause+target) or all of them, restoring every object the injection changed. */
export function clearFault(b:Board,which?:string|{cause:Cause;target?:FaultTarget}):Board{
 const all=faultsOf(b),hit=all.filter(f=>which===undefined||(typeof which==='string'?f.id===which:f.cause===which.cause&&(!which.target||JSON.stringify(f.target)===JSON.stringify({...f.target,...which.target}))));
 if(!hit.length)return b;let devices=b.devices,cables=b.cables;
 for(const f of [...hit].reverse()){devices=devices.map(d=>f.snap.devices[d.id]?structuredClone(f.snap.devices[d.id]!):d);cables=cables.map(c=>f.snap.cables[c.id]?structuredClone(f.snap.cables[c.id]!):c);}
 return {...b,devices,cables,netFaults:all.filter(f=>!hit.includes(f))} as Board;}

const VEND=(d?:Device):Vendor=>{if(!d)return 'ios';const f=flavorOf(d);if(['nxos','eos','junos','aruba','fortios','panos'].includes(f))return f as Vendor;if(d.kind==='workstation')return 'windows';if(d.kind==='server')return 'linux';return 'ios';};
/** Detection commands for a cause in the target device's own CLI (falls back to IOS, then any vendor listed). */
/** Commands to diagnose a fault on the target's own platform: `commands` run in this lab's CLI; `realGear` exist on real gear
    but are not simulated yet (show them as "on real gear", never as something to type here). */
export function detectFor(b:Board,f:{cause:Cause;target:FaultTarget}):{vendor:Vendor;commands:string[];realGear:string[]}{const e=catalogEntry(f.cause);
 const id=f.target.device??(f.target.cable?b.cables.find(c=>c.id===f.target.cable)?.a.device:undefined);const d=b.devices.find(x=>x.id===id);const v=VEND(d);
 const own=e.detect[v],real=e.realGear?.[v]??[];
 const cmds=own??(real.length?[]:e.detect.ios??Object.values(e.detect)[0]??[]);const port=f.target.port??(f.target.cable?b.cables.find(c=>c.id===f.target.cable)?.a.port:undefined);
 const ifn=port?(d?cliName(d,port):port):'<interface>',sub=(x:string)=>x.replace(/<if>/g,ifn);
 return {vendor:own||real.length?v:'ios',commands:cmds.map(sub),realGear:real.map(sub)};}

/** What a learner observes for a hidden (mystery) fault — never the cause or the fix. */
export function symptomOf(b:Board,f:ActiveFault):string{
 const nm=(id?:string)=>b.devices.find(d=>d.id===id)?.name??id??'?';const cb=f.target.cable?b.cables.find(c=>c.id===f.target.cable):undefined;
 const pn=(id:string|undefined,p:string)=>{const dv=b.devices.find(x=>x.id===id);return dv?portDisplayName(dv,p,'cli'):p;};const end=cb?`${nm(cb.a.device)} ${pn(cb.a.device,cb.a.port)} ↔ ${nm(cb.b.device)} ${pn(cb.b.device,cb.b.port)}`:`${nm(f.target.device)}${f.target.port?' '+pn(f.target.device,f.target.port):''}`;const d=nm(f.target.device);
 switch(f.cause){
  case 'dirty-connector':case 'bend-radius':return `${end}: input CRC errors rising and the link flapping`;
  case 'mpo-polarity':case 'wavelength-mismatch':case 'speed-mismatch':case 'fec-mismatch':return `${end}: link down although both ends are installed and powered`;
  case 'unidirectional':return `${end}: traffic crosses only one way (neighbour seen from one side only)`;
  case 'duplex-mismatch':return `${end}: link up but very slow, collisions and CRC errors in the counters`;
  case 'mtu-blackhole':return `Through ${d}: pings and small requests work, large transfers stall`;
  case 'stp-loop':return 'Every host lost connectivity at once; switch CPUs busy, MAC addresses flapping';
  case 'stp-root-access':return 'Traffic between switches takes an unexpected detour; some uplinks idle';
  case 'duplicate-ip':return `${d}: intermittent connectivity — works, drops, works again`;
  case 'dhcp-exhaustion':return `DHCP clients served by ${d} get no lease (169.254.x.x)`;
  case 'rogue-dhcp':return 'Some DHCP clients get an unexpected gateway and cannot leave their subnet';
  case 'cam-overflow':return `${d}: unicast traffic flooded to every port; performance drops`;
  case 'asymmetric-routing':return `Through ${d}: requests leave but replies never come back`;
  case 'nat-exhaustion':return `Through ${d}: existing sessions work, new connections to the internet fail`;
  case 'ospf-mtu':return `${d}: a routing neighbour${f.target.port?` on ${pn(f.target.device,f.target.port)}`:''} starts forming but never comes up; routes through it missing`;
  case 'bgp-flap':return `${d}: routing neighbour repeatedly drops and comes back (seen in logs); remote routes come and go`;
  case 'ecmp-polarization':return 'Some equal-cost links saturated while others are nearly idle';
  case 'microburst':return `${d}: output drops while average utilisation is low`;
  case 'pfc-storm':return 'GPU jobs hang: links up, no drops counted, but traffic makes no progress';
  case 'wifi-interference':return `Wi-Fi on ${d}: slow, high latency and retries despite good signal`;
  case 'dns-misconfig':return `${d}: pinging addresses works, names do not resolve`;
  case 'ntp-drift':return `${d}: HTTPS fails with certificate errors; log timestamps disagree`;
  case 'poe-overload':return `${d}: some phones/APs/cameras do not power up or keep rebooting`;
  case 'thermal':return `${d}: fans at full speed, forwarding slows`;
  case 'psu-loss':return `${d}: dark — every link on it is down`;
  case 'feed-loss':return `Several devices in rack ${b.racks.find(r=>r.id===f.target.rack)?.name??f.target.rack} went dark; others report an alarm`;}
 return `${end}: something is wrong`;}
/** Reveal or hide a fault (Failure lab mystery mode). */
export function setFaultHidden(b:Board,id:string,hidden:boolean):Board{return {...b,netFaults:faultsOf(b).map(f=>f.id===id?{...f,hidden}:f)} as Board;}

/** Symptom-level log lines for a hidden (mystery) fault: what a device really prints without naming the cause. */
export function symptomLogs(f:ActiveFault,name:string,port?:string):string[]{const p=port??'interface';
 const down=[`%LINK-3-UPDOWN: Interface ${p}, changed state to down`,`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${p}, changed state to down`];
 switch(f.cause){
  case 'dirty-connector':case 'bend-radius':return [`%LINK-3-UPDOWN: Interface ${p}, changed state to down`,`%LINK-3-UPDOWN: Interface ${p}, changed state to up`,`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${p}, changed state to up`];
  case 'mpo-polarity':case 'wavelength-mismatch':case 'speed-mismatch':case 'fec-mismatch':return down;
  case 'unidirectional':return [`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${p}, changed state to down`];
  case 'duplex-mismatch':return [`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${p}, changed state to up`];
  case 'ospf-mtu':return [`%OSPF-5-ADJCHG: Process 1, Nbr on ${p} from EXSTART to DOWN, Neighbor Down: Too many retransmissions`];
  case 'bgp-flap':return ['%BGP-5-ADJCHANGE: neighbor Down','%BGP-5-ADJCHANGE: neighbor Up'];
  case 'poe-overload':return [`%ILPOWER-5-IEEE_DISCONNECT: Interface ${p}: PD removed`];
  case 'thermal':return [`%ENVMON-4-FAN_SPEED: fan speed increased to 100% on ${name}`];
  case 'psu-loss':case 'feed-loss':return [`%PLATFORM-1-POWER: input power lost on ${name}`];
  case 'stp-loop':case 'cam-overflow':return [`%SW_MATM-4-MACFLAP_NOTIF: Host flapping between ports on ${name}`];
  default:return [];}}

// ------------------------------------------------------------------ applicability (manual injection + mystery picker)
/* A fault is offered only where it can really happen on this board: BGP flaps need a BGP speaker, fibre faults a fibre
   cable, FEC a 25G+ optic, PoE overload a PoE switch powering something, asymmetric routing a stateful firewall, and so on.
   The mystery picker draws only from applicable (cause, target) pairs, so the hidden fault always has symptoms. */
const NETK=new Set(['switch','router','firewall']);
const hasIp=(d:Device)=>!!(d.net?.host?.ip??d.net?.lease?.ip);
const l3If=(d:Device)=>Object.values(d.net?.ifaces??{}).filter(f=>(f as {ip?:string}).ip).length+Object.values(d.net?.svis??{}).filter(s=>(s as {ip?:string}).ip).length;
const routerish=(d:Device)=>d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&(!!d.net?.ipRouting||l3If(d)>1));
const peerAt=(b:Board,dev:string,port:string)=>{const c=b.cables.find(x=>(x.a.device===dev&&x.a.port===port)||(x.b.device===dev&&x.b.port===port));if(!c)return;const e=c.a.device===dev&&c.a.port===port?c.b:c.a;return {cable:c,dev:b.devices.find(d=>d.id===e.device),port:e.port};};
const nbrs=(b:Board,dev:string)=>b.cables.flatMap(c=>c.a.device===dev?[c.b.device]:c.b.device===dev?[c.a.device]:[]).map(id=>b.devices.find(d=>d.id===id)).filter((d):d is Device=>!!d);
const dataCable=(c:Cable)=>!/console|pwr-|power/.test(c.type??'');
const highSpeedOptic=(c:Cable)=>/(25|40|50|100|200|400|800)g/i.test(c.type??'')||/(sr4|dr4|fr4|lr4|sr8|dr8|aoc|dac)/i.test(c.type??'');
const natCapable=(d:Device)=>d.kind==='firewall'||/"nat/.test(JSON.stringify(d.net??{}));
const statefulFw=(d:Device)=>d.kind==='firewall'||Object.values(d.net?.acls??{}).some(a=>(a as {stateful?:boolean}).stateful);
const pfcCapable=(d:Device)=>{const n=(d.net??{}) as {roce?:unknown;qos?:{pfc?:unknown}};return d.kind==='switch'&&(!!n.roce||!!n.qos?.pfc);};
const poweredKinds=new Set(['ap','phone','camera']);
const ssidsOf=(d:Device)=>(d.net?.ssids??[]).length>0;

/** Can `cause` happen at `target` on this board? */
export function applicable(b:Board,cause:Cause,t:FaultTarget):boolean{
 const d=t.device?b.devices.find(x=>x.id===t.device):undefined,c=t.cable?b.cables.find(x=>x.id===t.cable):undefined;const e=catalogEntry(cause);if(!e)return false;
 if(e.needs==='cable'){if(!c||!dataCable(c))return false;
  if(['dirty-connector','bend-radius','mpo-polarity','wavelength-mismatch','unidirectional'].includes(cause))return c.media==='fiber';return true;}
 if(e.needs==='rack'){const r=b.racks.find(x=>x.id===t.rack);return !!r&&b.devices.some(x=>x.rack===r.id&&x.kind!=='patch');}
 if(e.needs==='port'){if(!d||!NETK.has(d.kind)||!t.port)return false;const p=peerAt(b,d.id,t.port);if(!p||!p.dev||!dataCable(p.cable))return false;
  switch(cause){
   case 'duplex-mismatch':return p.cable.media==='copper';
   case 'fec-mismatch':return p.cable.media==='fiber'&&highSpeedOptic(p.cable);
   case 'speed-mismatch':return true;
   case 'ospf-mtu':return !!d.net?.ospf&&!!p.dev.net?.ospf;
   default:return true;}}
 if(!d||d.kind==='patch'||d.kind==='power')return false;
 const swLinks=()=>b.cables.some(x=>{const a=b.devices.find(k=>k.id===x.a.device),z=b.devices.find(k=>k.id===x.b.device);return a?.kind==='switch'&&z?.kind==='switch';});
 switch(cause){
  case 'mtu-blackhole':return routerish(d)&&nbrs(b,d.id).length>=2;
  case 'stp-loop':return d.kind==='switch'&&swLinks();
  case 'stp-root-access':return d.kind==='switch'&&swLinks()&&nbrs(b,d.id).some(n=>hostsOf(b).includes(n));
  case 'duplicate-ip':return hostsOf(b).includes(d)&&hostsOf(b).some(o=>o!==d&&hasIp(o));
  case 'dhcp-exhaustion':return (d.net?.dhcpPools??[]).length>0;
  case 'rogue-dhcp':return (hostsOf(b).includes(d)||d.kind==='router')&&nbrs(b,d.id).length>0&&b.devices.some(o=>o!==d&&o.net?.host?.mode==='dhcp');
  case 'cam-overflow':return d.kind==='switch'&&nbrs(b,d.id).filter(n=>hostsOf(b).includes(n)).length>=2;
  case 'asymmetric-routing':return statefulFw(d)&&nbrs(b,d.id).length>=2;
  case 'nat-exhaustion':return natCapable(d)&&nbrs(b,d.id).length>=2;
  case 'bgp-flap':return (d.net?.bgp?.neighbors??[]).length>0;
  case 'ecmp-polarization':return routerish(d)&&nbrs(b,d.id).filter(routerish).length>=2;
  case 'microburst':return NETK.has(d.kind)&&nbrs(b,d.id).length>0;
  case 'pfc-storm':return pfcCapable(d);
  case 'wifi-interference':return (d.kind==='ap'||d.kind==='router')&&ssidsOf(d);
  case 'dns-misconfig':case 'ntp-drift':return (d.kind==='workstation'||d.kind==='server')&&nbrs(b,d.id).length>0;
  case 'poe-overload':return d.kind==='switch'&&nbrs(b,d.id).some(n=>poweredKinds.has(n.kind));
  case 'psu-loss':if(d.kind==='phone')return false;try{return psuBays(d).length===1;}catch{return false;}
  case 'thermal':return NETK.has(d.kind)||d.kind==='server';
  default:return true;}}

/** Every applicable target of a cause, labelled for the Failure lab picker. */
export function faultTargets(b:Board,cause:Cause):{label:string;t:FaultTarget}[]{const e=catalogEntry(cause);if(!e)return [];
 const name=(id:string)=>b.devices.find(d=>d.id===id)?.name??id;
 const pn=(id:string,port:string)=>{const d=b.devices.find(x=>x.id===id);try{return d?realPortName(d as never,port):port;}catch{return port;}};
 const all:{label:string;t:FaultTarget}[]=e.needs==='cable'?b.cables.map(c=>({label:`${name(c.a.device)} ${pn(c.a.device,c.a.port)} ↔ ${name(c.b.device)} ${pn(c.b.device,c.b.port)}`,t:{cable:c.id}}))
  :e.needs==='rack'?b.racks.map(r=>({label:r.name,t:{rack:r.id}}))
  :e.needs==='port'?b.cables.flatMap(c=>[c.a,c.b]).map(x=>({label:`${name(x.device)} ${pn(x.device,x.port)}`,t:{device:x.device,port:x.port}}))
  :b.devices.filter(d=>!/^ISP|Internet|carrier/i.test(d.name)).map(d=>({label:d.name,t:{device:d.id}}));
 return all.filter(x=>applicable(b,cause,x.t));}

/** Mystery picker: a uniformly chosen applicable (cause, target) pair; `pick` maps [0,1) (Math.random by default). */
export function pickMystery(b:Board,pick:()=>number=Math.random):{cause:Cause;t:FaultTarget}|undefined{
 const pool=FAULT_CATALOG.map(e=>({cause:e.cause,ts:faultTargets(b,e.cause)})).filter(x=>x.ts.length);if(!pool.length)return;
 const p=pool[Math.floor(pick()*pool.length)];return {cause:p.cause,t:p.ts[Math.floor(pick()*p.ts.length)].t};}

// ------------------------------------------------------------------ mystery mode: symptom-only evidence
/** Generic first-look commands for a layer — what to check, not where the answer is. */
export function symptomChecks(b:Board,f:ActiveFault):string[]{const e=catalogEntry(f.cause);const id=f.target.device??(f.target.cable?b.cables.find(c=>c.id===f.target.cable)?.a.device:undefined);const v=VEND(b.devices.find(x=>x.id===id));
 const L:Record<string,Partial<Record<Vendor,string[]>>>={
  phys:{ios:['show interfaces status','show interfaces counters errors','show logging'],nxos:['show interface brief','show interface counters errors','show logging last 50'],eos:['show interfaces status','show interfaces counters errors','show logging last 50'],junos:['show interfaces terse','show interfaces extensive','show log messages'],linux:['ip -s link','ethtool <if>','dmesg | tail'],windows:['ipconfig /all','ping <gateway>']},
  l2:{ios:['show interfaces status','show interfaces counters','show mac address-table','show logging'],nxos:['show interface brief','show interface counters','show mac address-table'],eos:['show interfaces status','show interfaces counters','show mac address-table'],junos:['show ethernet-switching table','show interfaces terse','show log messages'],linux:['ip neigh','ping <gateway>'],windows:['arp -a','ping <gateway>']},
  l3:{ios:['show ip interface brief','show ip route','show ip protocols','show logging'],nxos:['show ip interface brief','show ip route','show logging last 50'],eos:['show ip interface brief','show ip route','show logging last 50'],junos:['show interfaces terse','show route','show log messages'],fortios:['get router info routing-table all','diagnose debug flow'],panos:['show routing route','show log system'],linux:['ip route','traceroute <destination>'],windows:['route print','tracert <destination>']},
  app:{ios:['ping <destination>','traceroute <destination>','show logging'],linux:['ping <destination>','curl -v <url>','traceroute <destination>'],windows:['ping <destination>','tracert <destination>','nslookup <name>']},
  power:{ios:['show environment all','show power inline','show logging'],nxos:['show environment','show logging last 50'],eos:['show environment all','show logging last 50'],junos:['show chassis environment','show chassis alarms']}};
 const k=e.layer===0?'power':e.layer===1?'phys':e.layer===2?'l2':e.layer===3?'l3':'app';const t=L[k];return t[v]??t.ios??Object.values(t)[0]??[];}

/** Words that would give a hidden fault away (its cause, mechanism or fix) — findings and advice containing them are
    withheld while it is hidden. The symptom line itself is written to avoid them. */
export const GIVEAWAY:Record<Cause,RegExp>={
 'dirty-connector':/dirty|clean|connector|ferrule|bend|loss budget|Rx power/i,'bend-radius':/bend|radius|macro-?bend|Rx power|loss budget/i,'mpo-polarity':/polarity|Tx (is )?connected to Tx|MPO|type [ABC]\b/i,
 'wavelength-mismatch':/wavelength|850 ?nm|1310 ?nm|SR on one end|optic mismatch/i,'mtu-blackhole':/\bMTU\b|fragment|jumbo/i,'duplex-mismatch':/duplex|late collision/i,'speed-mismatch':/speed (mis|mismatch)|fixed rate|speed .* both ends/i,
 'fec-mismatch':/\bFEC\b|RS-FEC|FC-FEC|forward.error/i,'stp-loop':/spanning|\bSTP\b|loop|BPDU/i,'stp-root-access':/root bridge|\broot\b|spanning|\bSTP\b|priority/i,'unidirectional':/unidirectional|UDLD|one strand/i,
 'duplicate-ip':/duplicate|same (IP|address)|address conflict/i,'dhcp-exhaustion':/pool|exhaust|excluded|free address/i,'rogue-dhcp':/rogue|unauthori[sz]ed DHCP|DHCP snooping|second DHCP/i,'cam-overflow':/MAC table|\bCAM\b|mac.address.table (full|limit)/i,
 'asymmetric-routing':/asymmetric|state table|stateful|session (missing|not found)/i,'nat-exhaustion':/\bNAT\b|\bPAT\b|translation|port pool/i,'ospf-mtu':/\bMTU\b|EXSTART|database description/i,'bgp-flap':/\bBGP\b|flap|keepalive|hold.timer/i,
 'ecmp-polarization':/ECMP|polari[sz]|hash/i,'microburst':/microburst|burst|buffer/i,'pfc-storm':/\bPFC\b|pause|RoCE|watchdog|lossless/i,'wifi-interference':/interference|co-channel|channel|noise|airtime/i,
 'dns-misconfig':/\bDNS\b|name server|resolver/i,'ntp-drift':/\bNTP\b|clock|time ?source/i,'poe-overload':/\bPoE\b|power budget|inline power/i,'thermal':/thermal|temperature|inlet|overheat|°C/i,'psu-loss':/\bPSU\b|power supply/i,'feed-loss':/\bfeed\b|\bPDU\b|breaker/i};
export function hiddenGiveaway(b:Board):RegExp|undefined{const hs=liveFaults(b).filter(f=>f.hidden);if(!hs.length)return;return new RegExp(hs.map(f=>GIVEAWAY[f.cause].source).join('|'),'i');}
/** Active faults that touch none of the given devices / cables (e.g. "1 fault elsewhere on the board" beside a path verdict). */
export function faultsOffPath(b:Board,deviceIds:Iterable<string>,cableIds:Iterable<string>):number{const ds=new Set(deviceIds),cs=new Set(cableIds);
 return liveFaults(b).filter(f=>{const t=f.target;if(t.cable&&cs.has(t.cable))return false;if(t.device&&ds.has(t.device))return false;if(t.cable){const c=b.cables.find(x=>x.id===t.cable);if(c&&(ds.has(c.a.device)&&ds.has(c.b.device)))return false;}
  if(t.rack&&b.devices.some(d=>d.rack===t.rack&&ds.has(d.id)))return false;if(f.cause==='stp-loop'||f.cause==='rogue-dhcp')return ![...ds].some(id=>b.devices.find(d=>d.id===id)?.kind==='switch');return true;}).length;}
