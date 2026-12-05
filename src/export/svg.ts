/* Printable SVG drawings: rack elevations (front + rear, U numbers, labels, power totals) and a clean
   topology diagram (role-coloured icons, cable-type colours, legend, title block). Deterministic. */
import {at,deviceUnits,rackLabel,rackStandard,type Board,type Device} from '../board.ts';
import {linkDetail} from '../hardware.ts';
import {CABLE_TYPES} from '../cabling.ts';
import {CABLE_COLORS} from '../sceneCableAnchors.ts';
import {ROLE_STYLE,deviceRole,type Role} from '../roles.ts';
import {rackPower,rackThermal,powerProfile} from '../power.ts';
import {deviceModelLabel} from '../references.ts';

export const esc=(s:unknown)=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const hex=(n:number)=>'#'+n.toString(16).padStart(6,'0');
export const cableColor=(t:string|undefined)=>hex((CABLE_COLORS as Record<string,number>)[t??'']??0x6b7280);
const FONT='font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif"';
const r1=(n:number)=>Math.round(n*10)/10;
/** Last change on the board (newest cable plug time) as YYYY-MM-DD, so exports stay deterministic. */
export function boardDate(b:Board):string{const t=Math.max(0,...b.cables.map(c=>c.createdAt??0));return t?new Date(t).toISOString().slice(0,10):'';}
export function titleOf(b:Board){const p=b.project??{};return {company:p.company||'Network design',site:p.site||'',author:p.author||'',revision:p.revision||'draft',date:boardDate(b)};}

/* ======================================================================== topology */
export function topologySVG(b:Board):string{
 const W=1400,PAD=60,TITLE=96;
 const devs=[...b.devices];
 if(!devs.length)return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200" viewBox="0 0 600 200"><rect width="600" height="200" fill="#ffffff"/><text x="300" y="100" text-anchor="middle" ${FONT} font-size="16" fill="#475569">Empty board — nothing to draw.</text></svg>`;
 const xs=devs.map(d=>d.x),ys=devs.map(d=>d.y),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 const s=Math.min(1.2,(W-2*PAD)/Math.max(1,x1-x0)),H0=(y1-y0)*s;
 const X=(x:number)=>r1(PAD+(x-x0)*s+((W-2*PAD)-(x1-x0)*s)/2),Y=(y:number)=>r1(TITLE+PAD+(y-y0)*s);
 const roles=new Set<Role>(),types=new Set<string>();let anyDown=false;
 const t=titleOf(b),parts:string[]=[];
 // title block
 parts.push(`<g><rect x="20" y="16" width="${W-40}" height="${TITLE-28}" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>`,
  `<text x="40" y="48" font-size="22" font-weight="700" fill="#0f172a">${esc(t.company)}${t.site?` — ${esc(t.site)}`:''}</text>`,
  `<text x="40" y="70" font-size="13" fill="#475569">Network topology · ${devs.length} devices · ${b.cables.length} cables${t.author?` · ${esc(t.author)}`:''} · rev ${esc(t.revision)}${t.date?` · ${t.date}`:''}</text></g>`);
 // cables
 parts.push('<g stroke-linecap="round">');
 for(const c of b.cables){const a=at(b,c.a.device),z=at(b,c.b.device);if(!a||!z)continue;const up=linkDetail(b,c).up,ty=c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet');types.add(ty);if(!up)anyDown=true;
  parts.push(`<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(z.x)}" y2="${Y(z.y)}" stroke="${up?cableColor(ty):'#d23b3b'}" stroke-width="${/dac|aoc/.test(ty)?3:2}"${up?'':' stroke-dasharray="6 4"'} opacity="0.8"/>`);}
 parts.push('</g><g>');
 for(const d of devs.sort((p,q)=>p.name.localeCompare(q.name))){
  const role=deviceRole(d,b),st=ROLE_STYLE[role];roles.add(role);const cx=X(d.x),cy=Y(d.y),k=28/24;
  parts.push(`<g><rect x="${r1(cx-20)}" y="${r1(cy-20)}" width="40" height="40" rx="9" fill="${st.color}" stroke="#ffffff" stroke-width="2"/>`,
   `<path d="${st.icon}" transform="translate(${r1(cx-14)} ${r1(cy-14)}) scale(${r1(k*100)/100})" fill="none" stroke="${st.ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
   `<text x="${cx}" y="${r1(cy+34)}" font-size="11" text-anchor="middle" fill="#0f172a">${esc(d.name.length>28?d.name.slice(0,27)+'…':d.name)}</text></g>`);
 }
 parts.push('</g>');
 // legend: role swatches then cable types, wrapped onto as many lines as needed
 const items:{w:number;draw:(x:number,y:number)=>string}[]=[];
 for(const r of [...roles]){const st=ROLE_STYLE[r];items.push({w:34+st.label.length*6.6,draw:(x,y)=>`<rect x="${r1(x)}" y="${y}" width="14" height="14" rx="3" fill="${st.color}"/><text x="${r1(x+20)}" y="${y+12}">${esc(st.label)}</text>`});}
 for(const ty of [...types].sort()){const lbl=CABLE_TYPES[ty as keyof typeof CABLE_TYPES]?.label??ty;items.push({w:44+lbl.length*6.6,draw:(x,y)=>`<line x1="${r1(x)}" y1="${y+7}" x2="${r1(x+26)}" y2="${y+7}" stroke="${cableColor(ty)}" stroke-width="3"/><text x="${r1(x+32)}" y="${y+12}">${esc(lbl)}</text>`});}
 if(anyDown)items.push({w:120,draw:(x,y)=>`<line x1="${r1(x)}" y1="${y+7}" x2="${r1(x+26)}" y2="${y+7}" stroke="#d23b3b" stroke-width="3" stroke-dasharray="6 4"/><text x="${r1(x+32)}" y="${y+12}">No carrier</text>`});
 const ly0=Math.round(TITLE+PAD*2+H0+40),leg:string[]=[`<g font-size="12" fill="#334155"><text x="30" y="${ly0}" font-weight="700">Legend</text>`];let lx=30,ly=ly0+12;
 for(const it of items){if(lx+it.w>W-30){lx=30;ly+=24;}leg.push(it.draw(lx,ly));lx+=it.w;}
 leg.push('</g>');const H=ly+40;
 return [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>`,`<rect width="${W}" height="${H}" fill="#ffffff"/>`,...parts,...leg,'</svg>'].join('\n');
}

/* ======================================================================== rack elevations */
export function rackElevationsSVG(b:Board):string{
 const UH=14,RW=230,GAP=28,PAIR=RW*2+GAP+60,PER_LINE=3,TITLE=80;
 if(!b.racks.length)return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160" viewBox="0 0 600 160"><rect width="600" height="160" fill="#ffffff"/><text x="300" y="80" text-anchor="middle" ${FONT} font-size="16" fill="#475569">No racks on this board.</text></svg>`;
 const maxU=Math.max(...b.racks.map(r=>r.units)),cellH=maxU*UH+170,lines=Math.ceil(b.racks.length/PER_LINE);
 const W=Math.min(b.racks.length,PER_LINE)*PAIR+40,H=TITLE+lines*cellH+20,t=titleOf(b),parts:string[]=[];
 parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>`,`<rect width="${W}" height="${H}" fill="#ffffff"/>`,
  `<text x="24" y="40" font-size="20" font-weight="700" fill="#0f172a">${esc(t.company)}${t.site?` — ${esc(t.site)}`:''}: rack elevations</text>`,
  `<text x="24" y="62" font-size="12" fill="#475569">${b.racks.length} rack${b.racks.length===1?'':'s'} · front and rear · U1 at the bottom · rev ${esc(t.revision)}${t.date?` · ${t.date}`:''}</text>`);
 b.racks.forEach((r,i)=>{
  const ox=20+(i%PER_LINE)*PAIR+40,oy=TITLE+Math.floor(i/PER_LINE)*cellH+30,orv3=rackStandard(r)==='orv3',top=oy+40+(maxU-r.units)*UH;
  const devs=b.devices.filter(d=>d.rack===r.id&&deviceUnits(d)>0).sort((p,q)=>q.unit-p.unit);
  parts.push(`<g><text x="${ox}" y="${oy}" font-size="13" font-weight="700" fill="#0f172a">${esc(rackLabel(b,r.id))} · ${esc(r.name)}</text>`,`<text x="${ox}" y="${oy+14}" font-size="11" fill="#64748b">${orv3?'Open Rack V3 · 21-inch · 48 mm OpenU':'19-inch EIA'} · ${r.units} U</text>`);
  for(const [side,sx] of [['Front',ox],['Rear',ox+RW+GAP]] as const){
   parts.push(`<text x="${sx+RW/2}" y="${top-6}" font-size="11" text-anchor="middle" fill="#334155">${side}</text>`,`<rect x="${sx}" y="${top}" width="${RW}" height="${r.units*UH}" fill="#f1f5f9" stroke="#334155" stroke-width="2"/>`);
   for(let u=1;u<=r.units;u++){const y=top+(r.units-u)*UH;parts.push(`<line x1="${sx}" y1="${y}" x2="${sx+RW}" y2="${y}" stroke="#e2e8f0"/>`);if(side==='Front')parts.push(`<text x="${sx-6}" y="${y+UH-3}" font-size="9" text-anchor="end" fill="#94a3b8">${u}</text>`);}
   if(side==='Rear'&&orv3)parts.push(`<rect x="${sx+RW/2-4}" y="${top}" width="8" height="${r.units*UH}" fill="#d97706" opacity="0.5"><title>48 V busbar</title></rect>`);
   for(const d of devs){
    const h=deviceUnits(d),y=top+(r.units-(d.unit+h-1))*UH,st=ROLE_STYLE[deviceRole(d,b)],feed=powerProfile(d).feed;
    const lbl=side==='Front'?`${d.name}`:`${d.name} · ${feed==='busbar'?'busbar':feed==='ac'?'PSU A/B':feed}`;
    parts.push(`<g><rect x="${sx+3}" y="${y+1}" width="${RW-6}" height="${h*UH-2}" rx="2" fill="${side==='Front'?st.color:'#64748b'}" opacity="${side==='Front'?0.9:0.75}"><title>${esc(deviceModelLabel(d))}</title></rect>`,
     `<text x="${sx+8}" y="${y+Math.min(h*UH,28)/2+4}" font-size="10" fill="#ffffff">${esc((lbl.length>36?lbl.slice(0,35)+'…':lbl))}${h>=2&&side==='Front'?'':''}</text>`,
     ...(h>=2&&side==='Front'?[`<text x="${sx+8}" y="${y+Math.min(h*UH,28)/2+16}" font-size="8.5" fill="#e2e8f0">${esc(deviceModelLabel(d).slice(0,44))}</text>`]:[]),'</g>');
   }
  }
  const p=rackPower(b,r.id),th=rackThermal(b,r.id),by=top+r.units*UH+22;
  parts.push(`<text x="${ox}" y="${by}" font-size="11" fill="#0f172a">Power ${p.drawW} W of ${p.usableW} W usable (${p.feeds}) · ${devs.length} devices · ${devs.reduce((s,d)=>s+deviceUnits(d),0)} U used</text>`,
   `<text x="${ox}" y="${by+15}" font-size="11" fill="${p.overloaded?'#b91c1c':'#475569'}">Heat ${th.heatBtu} BTU/h · inlet ${th.inletC} °C → exhaust ${th.exhaustC} °C${p.overloaded?' · OVERLOADED':''}</text></g>`);
 });
 parts.push('</svg>');
 return parts.join('\n');
}
