export const references={
 'nexus-93180yc-fx3':{brand:'Cisco',model:'Nexus N9K-C93180YC-FX3',sfp:48,qsfp:6,fans:4,psus:2,finish:0x515b63,accent:0x5c97db,ratio:1.24,source:'https://www.cisco.com/c/en/us/td/docs/dcn/hw/nx-os/nexus9000/93180yc-fx3/cisco-nexus-93180yc-fx3-nx-os-mode-switch-hardware-installation-guide/m_overview1.html'},
 'qfx5120-48y':{brand:'Juniper',model:'QFX5120-48Y',sfp:48,qsfp:8,fans:5,psus:2,finish:0x8a9593,accent:0x8baf65,ratio:1.13,source:'https://www.juniper.net/documentation/us/en/quick-start/qfx5120/qfx5120-day-one-plus.pdf'},
 'cx-8325-jl625a':{brand:'HPE Aruba',model:'CX 8325-48Y8C · JL625A',sfp:48,qsfp:8,fans:6,psus:2,finish:0xadb1a9,accent:0xf4a458,ratio:1.18,source:'https://www.hpe.com/psnow/doc/a00056519enw'},
} as const;
export type Reference=keyof typeof references;
export function isReference(v:unknown):v is Reference{return typeof v==='string'&&Object.hasOwn(references,v);}
