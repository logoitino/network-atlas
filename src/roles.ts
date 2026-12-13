/* Device roles: one colour + one icon per role so a router, AP or server is recognisable at a glance
   in the 2D map, tray, 3D labels and cards. Pure data (no React) so 3D code can share it. */
import type {Board,Device} from './board.ts';

export type Role='router'|'firewall'|'core'|'switch'|'fabric'|'rsw'|'server'|'gpu'|'storage'|'pc'|'laptop'|'ap'|'phone'|'camera'|'patch'|'power'|'internet';
export type RoleStyle={label:string;color:string;ink:string;icon:string};

/* 24×24 stroke icons (Lucide-style paths, drawn for this app). */
export const ROLE_STYLE:Record<Role,RoleStyle>={
 router:{label:'Router',color:'#2563eb',ink:'#fff',icon:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7 12h10M14 9l3 3-3 3M10 9l-3 3 3 3'},
 firewall:{label:'Firewall',color:'#dc2626',ink:'#fff',icon:'M3 6h18v12H3zM3 10h18M3 14h18M9 6v4M15 10v4M9 14v4'},
 core:{label:'Core / L3 switch',color:'#7c3aed',ink:'#fff',icon:'M4 8h16v8H4zM8 12h8M12 8V4M12 20v-4M9 5l3-2 3 2M9 19l3 2 3-2'},
 switch:{label:'Switch',color:'#0d9488',ink:'#fff',icon:'M3 9h18v6H3zM7 12h.01M10 12h.01M13 12h.01M16 12h.01M6 6l-2 3M18 6l2 3'},
 fabric:{label:'Fabric switch',color:'#9333ea',ink:'#fff',icon:'M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4zM9 7h6M9 17h6M7 9v6M17 9v6M9 9l6 6M15 9l-6 6'},
 rsw:{label:'Rack switch (TOR)',color:'#0891b2',ink:'#fff',icon:'M4 4h16v5H4zM7 6.5h.01M10 6.5h.01M13 6.5h.01M8 9v4M12 9v4M16 9v4M6 13h4v6H6zM14 13h4v6h-4z'},
 server:{label:'Server',color:'#475569',ink:'#fff',icon:'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01M12 7h5M12 17h5'},
 gpu:{label:'AI / GPU server',color:'#16a34a',ink:'#fff',icon:'M4 6h16v12H4zM8 10h3v4H8zM13 10h3v4h-3zM2 9h2M2 15h2M20 9h2M20 15h2'},
 storage:{label:'Storage',color:'#b45309',ink:'#fff',icon:'M5 5c0-1.5 14-1.5 14 0v14c0 1.5-14 1.5-14 0zM5 5c0 1.5 14 1.5 14 0M5 10c0 1.5 14 1.5 14 0M5 15c0 1.5 14 1.5 14 0'},
 pc:{label:'PC / workstation',color:'#ea580c',ink:'#fff',icon:'M4 4h16v11H4zM9 19h6M12 15v4'},
 laptop:{label:'Laptop',color:'#ea580c',ink:'#fff',icon:'M5 5h14v10H5zM2 19h20l-2-4H4z'},
 ap:{label:'Wi-Fi access point',color:'#db2777',ink:'#fff',icon:'M12 18h.01M8.5 14.5a5 5 0 0 1 7 0M5 11a10 10 0 0 1 14 0M2 7.5a14 14 0 0 1 20 0'},
 phone:{label:'IP phone',color:'#ca8a04',ink:'#fff',icon:'M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z'},
 camera:{label:'IP camera',color:'#4b5563',ink:'#fff',icon:'M3 7h12v10H3zM15 10l6-3v10l-6-3M7 12h.01'},
 patch:{label:'Patch panel',color:'#0e7490',ink:'#fff',icon:'M3 8h18v8H3zM6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01'},
 power:{label:'Power shelf / BBU',color:'#a16207',ink:'#fff',icon:'M13 2L4 14h7l-1 8 9-12h-7z'},
 internet:{label:'Internet / ISP',color:'#0369a1',ink:'#fff',icon:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18'},
};

export function deviceRole(d:Device,b?:Board):Role{
 const m=String(d.modelKey??d.reference??'').toLowerCase(),n=d.name.toLowerCase();
 switch(d.kind){
  case 'router':return /isp|internet|wan\b/.test(n)?'internet':'router';
  case 'firewall':return 'firewall';
  case 'patch':return 'patch';
  case 'ap':return 'ap';
  case 'phone':return 'phone';
  case 'workstation':return /camera/.test(n)||/^g5-(bullet|dome)/.test(m)?'camera':/5680|laptop|precision/.test(m)||/laptop/.test(n)?'laptop':'pc';
  case 'server':return /grand-teton|gpu/.test(m)?'gpu':/bryce|grand-canyon|storage/.test(m)?'storage':'server';
  case 'switch':{
   if(/minipack|backpack|7368/.test(m)||/^fsw|fabric|spine/.test(n))return 'fabric';
   if(/wedge/.test(m)||/^rsw|tor\b|leaf/.test(n))return 'rsw';
   if(d.net?.ipRouting||/c9500|core/.test(m+n)||/^(core|dist)/.test(n))return 'core';
   void b;return 'switch';
  }
  default:return (d.kind as string)==='power'?'power':'server';
 }
}
export const roleStyle=(d:Device,b?:Board)=>ROLE_STYLE[deviceRole(d,b)];
