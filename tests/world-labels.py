"""v45 QA P1-11: city labels never overlap (one global collision pass: plates, WAN pills, device tags, room names) at the
opening view, at mid zoom and inside a data center; streetlights are upright poles with an arm and lamp head on the
sidewalks; the city opens framed with a comfortable margin; on a phone the hint wraps and the lighting bar never covers the
onboarding card. Run against a build: ATLAS_HTML=… python3 tests/world-labels.py"""
import sys,os,json,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
board=subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts'),'--city'],capture_output=True,text=True,check=True).stdout
RIG="(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1)"
OVERLAPS="""()=>{const els=[...document.querySelectorAll('.w3d-label,.w3d-wan,.w3d-pin,.w3d-room')].filter(e=>e.style.display!=='none'&&!e.classList.contains('hid')&&+getComputedStyle(e).opacity>.05);
 const r=els.map(e=>[e,e.getBoundingClientRect()]).filter(([,b])=>b.width>0);const bad=[];for(let i=0;i<r.length;i++)for(let j=i+1;j<r.length;j++){const a=r[i][1],b=r[j][1],ix=Math.min(a.right,b.right)-Math.max(a.left,b.left),iy=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
 if(ix>2&&iy>2)bad.push([r[i][0].textContent.trim().slice(0,30),r[j][0].textContent.trim().slice(0,30)]);}return {n:r.length,bad};}"""
def settle(page,ms=1200):
 page.wait_for_timeout(ms);page.wait_for_function(f'()=>{{const r={RIG};return r&&!r.active}}',timeout=10000);page.wait_for_timeout(500)
def no_overlap(page,where,min_labels=2):
 o=page.evaluate(OVERLAPS);assert o['n']>=min_labels and not o['bad'],(where,o);return o['n']
with sync_playwright() as p:
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900})
 ctx.add_init_script('if(!sessionStorage.getItem("ws-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board)+');localStorage.removeItem("atlas.world.light");sessionStorage.setItem("ws-seeded","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');settle(page,2000)
 # 1. opening shot: the sites fill the view with a comfortable margin (not a speck in an empty plane)
 cov=page.evaluate(f"""()=>{{const r={RIG},c=r.camera,b=r.dom.getBoundingClientRect();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;const sites=JSON.parse(localStorage.getItem('network-atlas-builder-v1')).sites;
  const X0=Math.min(...sites.map(s=>s.x))*.1,X1=Math.max(...sites.map(s=>s.x+s.w))*.1,Z0=Math.min(...sites.map(s=>s.y))*.1,Z1=Math.max(...sites.map(s=>s.y+s.h))*.1;
  for(const x of [X0,X1])for(const z of [Z0,Z1]){{const v=r.target.clone().set(x,0,z).project(c);const px=(v.x+1)/2*b.width,py=(1-v.y)/2*b.height;x0=Math.min(x0,px);x1=Math.max(x1,px);y0=Math.min(y0,py);y1=Math.max(y1,py);}}
  return {{fx:(x1-x0)/b.width,fy:(y1-y0)/b.height,x0,x1,y0,y1,W:b.width,H:b.height}};}}""")
 assert max(cov['fx'],cov['fy'])>.6,('sites fill the view',cov);assert cov['x0']>-2 and cov['x1']<cov['W']+2 and cov['y0']>-2 and cov['y1']<cov['H']+2,('every site in view',cov)
 n0=no_overlap(page,'city',3);import re;assert all(re.search(r'\d\s+device',t or '') for t in page.locator('.w3d-label small').all_inner_texts()),'"9 devices" keeps its space'
 page.screenshot(path=str(SHOTS/'wl-1-city.png'))
 art=page.evaluate('()=>window.__worldArt');assert art['streetlights']>10,art
 # 2. mid zoom toward the downtown block
 d0=page.evaluate(f'()=>{RIG}.getPose().radius')
 for i in range(4):page.mouse.move(720,470);page.mouse.wheel(0,-240);page.wait_for_timeout(120)  # over the downtown labels: the wheel still zooms the city
 settle(page);assert page.evaluate(f'()=>{RIG}.getPose().radius')<d0*.8,'wheel over labels zooms';no_overlap(page,'mid zoom',2);page.screenshot(path=str(SHOTS/'wl-2-mid.png'))
 # 3. inside DC-East: device tags and room names never overlap
 page.locator('.w3d-label').filter(has_text='DC-East').first.evaluate('e=>e.click()');settle(page,1500)
 for i in range(14):
  z=page.evaluate('()=>window.__worldZoom')
  if z and z['site'] and z['level']=='building':break
  page.mouse.move(720,500);page.mouse.wheel(0,-200);page.wait_for_timeout(150)
 settle(page,1500);z=page.evaluate('()=>window.__worldZoom');assert z['level'] in ('site','building'),z
 no_overlap(page,'inside DC-East',3);page.screenshot(path=str(SHOTS/'wl-3-inside-dc.png'))
 # 4. night city: lit lamp heads; still no overlaps
 page.get_by_role('button',name='World',exact=True).last.click();settle(page,1500)
 page.get_by_role('radiogroup',name='Lighting').get_by_role('radio',name='Night').click();settle(page,800)
 no_overlap(page,'night city',3);page.screenshot(path=str(SHOTS/'wl-4-night.png'))
 assert not L.errors,L.errors
 b.close()
 # 5. phone 390: empty world — onboarding card with no lighting bar over it, no clipped hint; with sites — bar clear of the tools
 b=launch(p);ctx=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 page=ctx.new_page();L=Lab(page,'world');page.evaluate('()=>{localStorage.setItem("network-atlas-builder-v1",JSON.stringify({devices:[],cables:[],racks:[]}))}');page.reload();page.wait_for_selector('main.builder')
 sel=page.get_by_label('Workspace',exact=True)
 page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_timeout(1500)
 assert page.locator('.wv-empty').count()==1 and page.locator('.w3d-light').count()==0,'no lighting bar over the onboarding card'
 hint=page.locator('.w3d-hint');assert (not hint.is_visible()) or hint.evaluate('e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth'),'hint not clipped'
 page.screenshot(path=str(SHOTS/'wl-5-phone-empty.png'))
 page.evaluate('b=>{localStorage.setItem("network-atlas-builder-v1",b)}',board);page.reload();page.wait_for_selector('main.builder');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_timeout(2500)
 boxes=page.evaluate("""()=>{const r=s=>{const e=document.querySelector(s);if(!e)return null;const b=e.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom]};return {light:r('.w3d-light'),tools:r('.w3d-crumbs'),hint:r('.w3d-hint'),W:innerWidth}}""")
 L2,T2,H2=boxes['light'],boxes['tools'],boxes['hint']
 inter=lambda a,c:a and c and min(a[2],c[2])-max(a[0],c[0])>0 and min(a[3],c[3])-max(a[1],c[1])>0
 assert L2 and not inter(L2,T2) and not inter(L2,H2) and L2[2]<=boxes['W']+1,boxes
 assert page.locator('.w3d-hint').evaluate('e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth'),'phone hint inside the screen'
 page.wait_for_timeout(600);clip=page.evaluate("()=>[...document.querySelectorAll('.w3d-label,.w3d-wan')].filter(e=>e.style.display!=='none'&&!e.classList.contains('hid')).map(e=>{const b=e.getBoundingClientRect();return [e.textContent.trim().slice(0,24),Math.round(b.left),Math.round(b.right)]}).filter(([,l,r])=>l<-1||r>innerWidth+1)")
 assert not clip,('phone: plates and pills stay inside the screen',clip)
 page.screenshot(path=str(SHOTS/'wl-6-phone-city.png'))
 b.close()
print('world-labels: ok',n0)
