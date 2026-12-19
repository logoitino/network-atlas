/* Datasheet capability model types (owned by src/specs). Every number is a vendor public-datasheet value unless the
   spec's `confidence` is 'approx' or the field is listed in `approx` — those are class figures or OCP-public estimates. */

export type OsFamily='IOS-XE'|'IOS-XR'|'NX-OS'|'EOS'|'Junos'|'AOS-CX'|'FortiOS'|'FortiSwitchOS'|'PAN-OS'|'FTD'|'SONiC'|'SAOS'|'RLS'|'Nodegrid OS'|'Polatis OCS'|'TMOS'|'ADE-OS'|'NetCloud OS'|'RouterOS'|'UniFi OS'|'Linux'|'Windows'|'Cisco PhoneOS'|'AP firmware'|'Router firmware'|'BMC firmware'|'Meraki'|'Cumulus Linux'|'NVOS'|'none';
export type PoeStd='802.3af'|'802.3at'|'802.3bt-t3'|'802.3bt-t4'|'UPOE'|'UPOE+';
export type Connector='QSFP112'|'QSFP-DD800'|'OSFP-RHS'|'RJ45'|'SFP'|'SFP+'|'SFP28'|'SFP56'|'QSFP'|'QSFP+'|'QSFP28'|'QSFP56'|'QSFP-DD'|'OSFP'|'OSFP1600'|'MPO'|'LC'|'SC/APC'|'PON'|'USB'|'RJ45-console'|'USB-C'|'SmartSerial';

export type PortGroup={
 count:number;connector:Connector;speedsG:number[];poe?:PoeStd;mgig?:boolean;breakout?:string;
 /** Role shown in datasheet rows: 'access', 'uplink', 'WAN', 'BMC' … */role?:string;
 /** false = real port the 2D/3D faceplate does not model (flagged for the hardware agent). */faceplate?:false;
 /** Connector the faceplate draws when it differs from the real one (flagged). */faceplateAs?:Connector;
 /** Passive pass-through shown but not simulated (excluded from faceplate comparison, not flagged). */passive?:true;
 note?:string;
};
export type UplinkModule={pid:string;ports:PortGroup[];note?:string};
export type PsuOption={pid?:string;watts:number;type:'AC'|'DC';efficiency?:string};
export type FeatureEntry={s:'yes'|'no'|'licence';licence?:string;note?:string;approx?:boolean;/** Simulator stand-in: the lab lets you configure it even though the real platform does not (reported as info). */lab?:string};
export type LicenceTier={name:string;unlocks:string};
export type Confidence='datasheet'|'approx';

export type DeviceSpec={
 vendor:string;model:string;/** Other catalog keys this record answers to (hardware-agent naming variants). */keys?:string[];sku?:string[];family?:string;osFamily?:OsFamily;licenceTiers?:LicenceTier[];
 // physical
 rackUnits?:number;dimensionsMm?:{w:number;d:number;h:number};/** Shipping configuration weight (typical: chassis + PSUs/fans as shipped). */weightKg?:number;
 /** Fully loaded weight (all cards/PSUs/drives) when it differs materially. */weightKgLoaded?:number;/** Chassis-only (empty) weight for modular gear. */weightKgEmpty?:number;weightNote?:string;
 /** Rail / mounting kit: '2-post', '4-post', 'tool-less sliding', 'wall', 'ceiling', 'desk' … */rails?:string;airflow?:string[];operatingTempC?:{min:number;max:number};
 psu?:{slots:number;options:PsuOption[];redundancy?:string;fixed?:boolean;/** PID shipped by default (what the lab's PSU bays hold). */default?:string};fans?:{trays:number;hotSwap:boolean};powerW?:{typical?:number;max?:number;/** the datasheet figures are the switch's own draw, without the PoE load (power.ts keeps a PoE-inclusive max; the Datasheet tab says so) */excludesPoe?:true;
  /** both datasheet figures are measured under full PoE load (e.g. FortiSwitch average / maximum): the max is the PoE-inclusive max, but the typical
      is no idle figure, so power.ts keeps its own no-PoE typical (hardware psuCapacity baseW; world/infra adds the PoE load on top) and the Datasheet tab says so */underPoeLoad?:true};mtbfHours?:number;
 // ports
 ports?:PortGroup[];uplinkModules?:UplinkModule[];/** Module the faceplate draws in the uplink bay. */modelledModule?:string;/** `ports` already lists the full module population (modular chassis). */modulesCounted?:true;
 console?:string;mgmt?:string;usb?:string;
 /** PoE budget (W) by installed PSU count (index 1 = one PSU, 2 = two PSUs). */poeBudgetW?:{[psus:number]:number};poeNote?:string;
 // performance
 switchingCapacityGbps?:number;forwardingMpps?:number;latencyUs?:number;bufferMB?:number;macEntries?:number;ipv4Routes?:number;ipv6Routes?:number;arpEntries?:number;
 multicastRoutes?:number;aclEntries?:number;qosEntries?:number;vlansMax?:number;vlanIdRange?:[number,number];reservedVlans?:[number,number][];stpInstances?:number;svisMax?:number;
 lagGroups?:number;lagMembersMax?:number;jumboMtu?:number;vrfMax?:number;ecmpPaths?:number;hsrpGroups?:number;natEntries?:number;dramGB?:number;flashGB?:number;
 stack?:{technology:string;members:number;bandwidthGbps?:number;note?:string};
 features?:Record<string,FeatureEntry>;
 cooling?:{type:'air'|'liquid'|'hybrid';liquidShare?:number;note?:string};
 // security appliances
 firewall?:{firewallThroughputGbps?:number;threatProtectionGbps?:number;ipsGbps?:number;ngfwGbps?:number;ipsecVpnGbps?:number;sslVpnGbps?:number;maxSessions?:number;newSessionsPerSec?:number;maxVpnTunnels?:number;clientVpnTunnels?:number;interfaces?:string};
 // wireless
 wireless?:{standard:'Wi-Fi 5'|'Wi-Fi 6'|'Wi-Fi 6E'|'Wi-Fi 7';radios:{band:string;streams:number;maxPhyMbps?:number}[];aggregateMbps?:number;maxClients?:number;recommendedClients?:number;uplink?:{speedG:number;poe?:PoeStd;ports?:number};antenna?:string;mesh?:boolean;ble?:string};
 // servers
 server?:{cpuSockets?:number;cpuFamily?:string;maxCores?:number;maxMemoryGB?:number;dimmSlots?:number;driveBays?:string;nicOptions?:string[];pcieSlots?:string;gpus?:string;bmc?:string};
 // endpoints
 endpoint?:{nicG?:number;wifi?:string;poe?:{class:number;std:PoeStd;watts:number;fullFunction?:PoeStd;reduced?:string};lineKeys?:number;pcPort?:boolean;display?:string;codecs?:string[];cpu?:string;memory?:string};
 /** Powered-device requirement for APs/phones (what the PSE port must deliver). */
 pd?:{class:number;watts:number;fullFunction:PoeStd;minimum:PoeStd;reduced?:string;note?:string};
 notes?:string[];
 source:{title:string;url?:string;date?:string};confidence:Confidence;/** Fields that are estimates even when confidence is 'datasheet'. */approx?:string[];
};
