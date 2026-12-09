"""v46: 2D map device names avoid cable runs (and never slide onto a role badge or a chassis) — on the MPLS L3VPN lab no CE/PE name sits across a core cable (names take
the other side of the chassis, or the side crossing fewer runs). Run against a build: ATLAS_HTML=… python3 tests/map-labels.py"""
import sys,os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
CROSS="""()=>{const svg=document.querySelector('svg.builder-diagram');const paths=[...svg.querySelectorAll('.cable-route')];const pts=[];
 for(const p of paths){const n=p.getTotalLength?p.getTotalLength():0,m=p.getScreenCTM();if(!n||!m)continue;for(let i=0;i<=80;i++){const q=p.getPointAtLength(n*i/80);pts.push([m.a*q.x+m.c*q.y+m.e,m.b*q.x+m.d*q.y+m.f]);}}
 return [...svg.querySelectorAll('text.dev-name')].filter(t=>!t.classList.contains('crowded')&&t.getBBox().width>0).map(t=>{const b=t.getBoundingClientRect();
  const solid=[...svg.querySelectorAll('.role-badge,.faceplate')].map(e=>e.getBoundingClientRect()).filter(q=>q.width>0&&q.left<b.right-1&&q.right>b.left+1&&q.top<b.bottom-1&&q.bottom>b.top+1).length;
  return [t.textContent.trim(),pts.filter(([x,y])=>x>b.left+1&&x<b.right-1&&y>b.top+1&&y<b.bottom-1).length+solid];});}"""
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Service provider MPLS L3VPN');page.wait_for_timeout(1200)
 if page.get_by_label('Workspace view',exact=True).count():L.view('2d')
 page.wait_for_selector('svg.builder-diagram .cable-route');page.wait_for_timeout(800)
 res=page.evaluate(CROSS);bad=[(n,k) for n,k in res if k>0 and ('CE' in n or 'PE' in n)]
 page.screenshot(path=str(SHOTS/'ml-mpls-2d.png'))
 assert res and not bad,('CE/PE names cross a cable',bad,res)
 assert not L.errors,L.errors
 b.close()
print('map-labels: ok',sum(k>0 for _,k in res),'of',len(res),'names touch any cable')
