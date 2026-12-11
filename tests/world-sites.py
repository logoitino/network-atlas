"""World / 3D city building grouping (v44): every building's devices sit inside an OUTLINE in the site colour with a name
plate ("Smith House · 9 devices") at every zoom (far = compact pin + count badge); hovering a building highlights its
outline and lists its devices; devices in no building are labelled "Outside any building"; WAN links between outlines
carry labels; a device card shows its Site and moving it to another building updates both plates; Open in Network
Builder shows that building as a labelled site outline in the 2D map (data-site-frame); Back to city returns.
Run against a build: ATLAS_HTML=… python3 tests/world-sites.py"""
import sys,os,json,re,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
board=subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts')],capture_output=True,text=True,check=True).stdout
B=json.loads(board);site={s['name']:s for s in B['sites']};HOME,DC=site['Smith House']['id'],site['DC-East']['id']
n=lambda sid,b=B:sum(1 for d in b['devices'] if d.get('site')==sid)
Z='()=>window.__worldZoom||null'
with sync_playwright() as p:
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900},reduced_motion='reduce' if os.environ.get('WZ_REDUCED') else 'no-preference')
 ctx.add_init_script('if(!sessionStorage.getItem("ws-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board)+');sessionStorage.setItem("ws-seeded","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.wait_for_selector('.world-view')
 page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1600)
 plate=lambda name:page.locator('.w3d-label').filter(has_text=name).first
 # 1. one name plate per building with its device count, and the outside group
 assert plate('Smith House').get_attribute('aria-label')==f'Smith House · {n(HOME)} devices',plate('Smith House').get_attribute('aria-label')
 assert plate('DC-East').get_attribute('aria-label')==f'DC-East · {n(DC)} devices'
 assert 'Outline of the' in (plate('DC-East').get_attribute('data-outline') or '')
 # Unassigned devices stay hidden in World by default until the user ticks "Show unassigned"
 assert page.locator('.w3d-outside').count()==0,'unassigned devices hidden in World until opted in'
 page.locator('.wv-unassigned-toggle input[type="checkbox"]').check();page.wait_for_timeout(400)
 out=page.locator('.w3d-outside');assert out.is_visible() and out.get_attribute('aria-label')=='Outside any building · 1 device',out.get_attribute('aria-label')
 assert page.locator('.w3d-wan').count()>=2 and re.match(r'^(Fibre|Copper) WAN · \d+ links?$',page.locator('.w3d-wan').first.inner_text())
 # 2. hover a building: its outline is emphasised and its devices are listed
 plate('DC-East').hover();page.wait_for_timeout(400)
 card=page.locator('.w3d-sitecard');assert card.is_visible(),'hover card';t=card.inner_text();assert 'DC-East' in t and f'{n(DC)} devices' in t and 'more' in t,t
 assert 'hl' in (plate('DC-East').get_attribute('class') or ''),'plate/outline highlighted'
 page.screenshot(path=str(SHOTS/'ws-1-city-outlines.png'))
 out.hover();page.wait_for_timeout(300);assert 'Street cabinet SW' in card.inner_text()
 page.mouse.move(700,860);page.wait_for_timeout(200)
 # 3. fly into the house: device tags appear inside its outline
 plate('Smith House').click();page.wait_for_timeout(1500)
 for i in range(14):
  z=page.evaluate(Z)
  if z and z['site']==HOME and z['level']=='building':break
  page.mouse.move(720,470);page.mouse.wheel(0,-200);page.wait_for_timeout(150)
 page.wait_for_timeout(900);z=page.evaluate(Z);assert z['site']==HOME and z['level'] in ('site','building'),z
 crumbs=page.get_by_role('navigation',name='Zoom level').inner_text();assert crumbs.startswith('World') and 'Smith House' in crumbs,crumbs
 pins=page.locator('.w3d-pin:visible');assert pins.count()>=2,pins.count()
 # 4. assignment: the device card says which building, and moving it updates both plates
 name=pins.first.inner_text().strip();pins.first.click();page.wait_for_timeout(300)
 pick=page.get_by_label(f'Site of {name}');assert pick.is_visible();assert pick.input_value()==HOME
 page.screenshot(path=str(SHOTS/'ws-2-house-cutaway.png'))
 pick.select_option(DC);page.wait_for_timeout(900)
 nb=L.board();moved=next(d for d in nb['devices'] if d['name']==name);assert moved['site']==DC,moved.get('site')
 assert plate('Smith House').get_attribute('aria-label')==f'Smith House · {n(HOME)-1} device{"" if n(HOME)-1==1 else "s"}'
 assert plate('DC-East').get_attribute('aria-label')==f'DC-East · {n(DC)+1} devices'
 page.get_by_label(f'Site of {name}').select_option(HOME);page.wait_for_timeout(900);assert next(d for d in L.board()['devices'] if d['name']==name)['site']==HOME
 page.get_by_role('button',name='Close',exact=True).first.click()
 # 5. Open in Network Builder: the house is a labelled site outline in the 2D map
 page.get_by_role('button',name='Open in Network Builder',exact=True).first.click()
 page.wait_for_function("()=>location.hash==='#network'",timeout=8000);page.wait_for_timeout(1000)
 frame=page.locator(f'[data-site-frame="{HOME}"]')
 if not frame.count():
  if page.get_by_label('Workspace view',exact=True).count():L.view('2d')
  page.wait_for_timeout(500)
 assert frame.count()==1 and frame.get_attribute('data-site-name')=='Smith House',frame.count()
 assert 'on' in frame.get_attribute('class'),'the opened building is emphasised'
 page.wait_for_function("id=>{const g=document.querySelector(`[data-site-frame=\"${id}\"]`);if(!g)return false;const r=g.getBoundingClientRect();return r.width>200&&r.top+r.height/2>70&&r.top+r.height/2<900}",arg=HOME,timeout=9000);fb=frame.bounding_box();assert fb and 0<fb['x']+fb['width']/2<1440 and 70<fb['y']+fb['height']/2<900 and fb['width']>200,('the opened building is framed on screen',fb)
 assert 'Smith House' in page.locator('body').inner_text()
 page.wait_for_timeout(1500);page.screenshot(path=str(SHOTS/'ws-3-builder-outline.png'))
 # 6. Back to city
 back=page.get_by_role('button',name='← Back to city')
 if back.count() and back.first.is_visible():back.first.click()
 else:page.locator('main.builder .breadcrumb .crumb-world').first.click()
 page.wait_for_selector('canvas.w3d-canvas');page.wait_for_function("()=>location.hash==='#world'");page.wait_for_timeout(1600)
 assert plate('Smith House').count() and page.locator('.w3d-outside').count()
 assert not L.errors,L.errors
 # v50: the site card keeps clear of the view cube (hardware's corner: top-right) and a docked / floating workspace panel
 b.close();b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900})
 ctx.add_init_script('if(!sessionStorage.getItem("card-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts'),'--city'],capture_output=True,text=True,check=True).stdout)+');sessionStorage.setItem("card-seeded","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1800)
 page.evaluate("""()=>{const sc=document.querySelector('.scene.full-canvas')||document.body;const r=sc.getBoundingClientRect();
  if(!document.querySelector('.viewcube')){const v=document.createElement('div');v.className='viewcube';v.dataset.qa='1';Object.assign(v.style,{position:'fixed',right:'12px',top:(r.top+50)+'px',width:'84px',height:'104px',zIndex:7,background:'#fff'});document.body.appendChild(v);}
  const f=document.createElement('div');f.className='ws-float ws-inspector';f.dataset.qa='1';Object.assign(f.style,{position:'fixed',right:'110px',top:(r.top+170)+'px',width:'360px',height:'520px',zIndex:7});document.body.appendChild(f);}""")
 hits=[]
 for el in page.locator('.w3d-label').all():
  name=el.inner_text().split('\n')[0];el.evaluate('e=>e.dispatchEvent(new PointerEvent("pointerenter"))');page.wait_for_timeout(350)
  r=page.evaluate("""()=>{const c=document.querySelector('.w3d-sitecard');if(!c||c.style.display==='none')return null;const a=c.getBoundingClientRect();const ov=[...document.querySelectorAll('.viewcube,.ws-float')].map(e=>e.getBoundingClientRect()).filter(b=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top).length;return {ov,a:[a.left,a.top,a.right,a.bottom].map(Math.round)}}""")
  if name.startswith('DC-East'):page.screenshot(path=str(Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'))/'wsc-card-clear.png'))
  el.evaluate('e=>e.dispatchEvent(new PointerEvent("pointerleave"))');page.wait_for_timeout(150)
  if r and r['ov']:hits.append((name,r))
 assert not hits,('site card overlaps the view cube / workspace panel',hits)
 b.close()
 # v50: the city fills the workspace with the tray docked on any edge, at 1280 / 1440 / 1840
 from _world_fill import check_world_fills
 from _legacy import URL as _U
 fill=check_world_fills(p,launch,_U,board,shots=os.environ.get('WZ_SHOTS','/tmp/atlas/wz')+'/wsf-tray-left-1440.png')
print('world-sites: ok',f'(fills the workspace: {len(fill)} layouts)')
