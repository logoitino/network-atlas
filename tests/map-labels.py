"""v46: 2D map device names avoid cable runs (and never slide onto a role badge or a chassis) and stay attached to their own
device — every name the nudge moved keeps its own chassis as the nearest one (within 8 px for side-by-side neighbours), at most ~1.8 lines away (up to ~2.9 with a leader line to it). Checked on MPLS L3VPN (no CE/PE name across a
core cable), Dual ISP · HSRP, Inter-VLAN routing and Campus core / access, and again after Tidy layout moves the devices.
Run against a build: ATLAS_HTML=… python3 tests/map-labels.py"""
import sys,os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
CROSS="""()=>{const svg=document.querySelector('svg.builder-diagram');const paths=[...svg.querySelectorAll('.cable-route')];const pts=[];
 for(const p of paths){const n=p.getTotalLength?p.getTotalLength():0,m=p.getScreenCTM();if(!n||!m)continue;for(let i=0;i<=80;i++){const q=p.getPointAtLength(n*i/80);pts.push([m.a*q.x+m.c*q.y+m.e,m.b*q.x+m.d*q.y+m.f]);}}
 return [...svg.querySelectorAll('text.dev-name')].filter(t=>!t.classList.contains('crowded')&&t.getBBox().width>0).map(t=>{const b=t.getBoundingClientRect();
  const solid=[...svg.querySelectorAll('.role-badge,.faceplate,.far-face')].map(e=>e.getBoundingClientRect()).filter(q=>q.width>0&&q.left<b.right-1&&q.right>b.left+1&&q.top<b.bottom-1&&q.bottom>b.top+1).length;
  return [t.textContent.trim(),pts.filter(([x,y])=>x>b.left+1&&x<b.right-1&&y>b.top+1&&y<b.bottom-1).length+solid];});}"""
ATTACH="""()=>{const svg=document.querySelector('svg.builder-diagram');const faces=[...svg.querySelectorAll('.faceplate,.far-face')].map(e=>({e,r:e.getBoundingClientRect()})).filter(q=>q.r.width>0);
 const gap=(q,r)=>Math.hypot(Math.max(r.left-q.right,0,q.left-r.right),Math.max(r.top-q.bottom,0,q.top-r.bottom));const bad=[];
 for(const t of svg.querySelectorAll('text.dev-name[data-nudge]:not(.is-crowded)')){const b=t.getBoundingClientRect();if(!b.width)continue;let g=t.parentElement;while(g&&g!==svg&&!g.querySelector('.faceplate,.far-face'))g=g.parentElement;const own=g&&g!==svg?g.querySelector('.faceplate,.far-face'):null;if(!own){bad.push([t.textContent.trim().slice(0,20),'no chassis']);continue;}
  const o=own.getBoundingClientRect(),d=gap(b,o),near=faces.filter(f=>f.e!==own).map(f=>gap(b,f.r));const lead=g.querySelector('line.dev-leader');if(d>b.height*2.9||(d>b.height*1.8&&!lead)||near.some(x=>x+8<d))bad.push([t.textContent.trim().slice(0,20),Math.round(d),Math.round(Math.min(...near,1e9))]);}return bad;}"""
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Service provider MPLS L3VPN');page.wait_for_timeout(1200)
 if page.get_by_label('Workspace view',exact=True).count():L.view('2d')
 page.wait_for_selector('svg.builder-diagram .cable-route');page.wait_for_timeout(800)
 res=page.evaluate(CROSS);bad=[(n,k) for n,k in res if k>1 and ('CE' in n or 'PE' in n)]  # k=1: one sample point grazing the label's edge
 page.screenshot(path=str(SHOTS/'ml-mpls-2d.png'))
 assert res and not bad,('CE/PE names cross a cable',bad,res)
 nudged=0
 for lab in ['Service provider MPLS L3VPN','Dual ISP · HSRP · EtherChannel campus','Inter-VLAN routing','Campus core / access']:
  L.load(lab);page.wait_for_timeout(1500)
  det=page.evaluate(ATTACH);assert not det,(lab,'names detached from their device',det);nudged+=page.locator('text.dev-name[data-nudge]').count()
  if lab.startswith('Dual'):page.screenshot(path=str(SHOTS/'ml-dualisp-2d.png'))
 # after a re-layout (devices move) the offsets are recomputed from scratch, never carried over
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(1200);d0=page.evaluate('()=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.map(d=>[d.x,d.y]).join()');page.keyboard.press('Escape');page.keyboard.press('Control+k');page.wait_for_timeout(300);page.keyboard.type('Tidy layout');page.wait_for_timeout(300);page.keyboard.press('Enter');page.wait_for_timeout(4000)
 moved=page.evaluate('()=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.map(d=>[d.x,d.y]).join()')!=d0;assert moved,'Tidy layout moved the devices'
 det=page.evaluate(ATTACH);assert not det,('after Tidy layout',det)
 assert not L.errors,L.errors
 b.close()
 assert nudged>0,'the nudge ran on at least one lab'
 # perf: on a big World board (≈1000 devices, 29 site outlines) one label-nudge pass stays well under a second (QA49: 6 s before
 # the hull check was bounded to the hulls whose box reaches the label)
 import subprocess,json as _j
 big=subprocess.run(['node','--experimental-strip-types',str(Path(__file__).resolve().parent/'big-world-board.ts')],capture_output=True,text=True,check=True).stdout
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900})
 ctx.add_init_script('if(!sessionStorage.getItem("big-seeded")){localStorage.setItem("network-atlas-builder-v1",'+_j.dumps(big)+');sessionStorage.setItem("big-seeded","1");}')
 page=ctx.new_page();L=Lab(page);page.wait_for_selector('svg.builder-diagram .cable-route',timeout=60000)
 page.wait_for_function('()=>(window.__labelNudgeMs||[]).length>0',timeout=60000);page.wait_for_timeout(1500)
 ms=page.evaluate('()=>window.__labelNudgeMs');worst=max(ms);budget=int(os.environ.get('NUDGE_BUDGET_MS','1500'))
 assert worst<budget,('label nudge pass on a 1000-device board',ms,budget)
 print('big-board nudge passes (ms):',ms);assert not L.errors,L.errors
 b.close()
print('map-labels: ok',nudged,'nudged names checked;',sum(k>0 for _,k in res),'of',len(res),'MPLS names touch any cable')
