"""World / 3D city semantic zoom: approaching a building fades its shell to a cutaway and reveals that site's devices
(interior built only for nearby sites), hovering a device shows its summary, "Open in Network Builder" glides in and
cross-fades into the Builder with the site's devices selected and framed, and "Back to city" returns to the 3D city at
the pose the user left from. Run against a build: ATLAS_HTML=… python3 tests/world-zoom.py"""
import sys,os,math
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
Z='()=>window.__worldZoom||null'
RIG="(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1)"
def wait_for(page,expr,timeout=12000):page.wait_for_function(expr,timeout=timeout)
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce' if os.environ.get('WZ_REDUCED') else 'no-preference');L=Lab(page)
 L.load('Campus core / access')
 page.get_by_role('button',name='World',exact=True).first.click();page.wait_for_selector('.world-view')
 auto=page.get_by_role('button',name='Turn them into sites automatically')
 if auto.count():auto.click()
 else:page.get_by_role('button',name='Auto-assign',exact=False).first.click()
 page.wait_for_timeout(300)
 sites=[s for s in L.board()['sites'] if s['kind']!='isp'];assert sites,'auto-assign made sites'
 site=max(sites,key=lambda s:sum(1 for d in L.board()['devices'] if d.get('site')==s['id']))
 ndev=sum(1 for d in L.board()['devices'] if d.get('site')==site['id']);assert ndev>=3,ndev
 page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1500)
 # 1. city: closed buildings, no interiors drawn
 z=page.evaluate(Z);assert z and z['level']=='city' and z['devicesShown']==0 and not z['interiors'],z
 page.screenshot(path=str(SHOTS/'wz-1-city.png'))
 # 2. zoom in on the building with the wheel (dolly to the cursor) until the cutaway reveals its devices
 lab=page.locator('.w3d-label').filter(has_text=site['name']).first;lb=lab.bounding_box()
 x,y=lb['x']+lb['width']/2,lb['y']+lb['height']+30
 seen=[]
 for i in range(40):
  page.mouse.move(x,y);page.mouse.wheel(0,-240);page.wait_for_timeout(140)
  z=page.evaluate(Z);seen.append(z['level'])
  if z['level']=='building' and z['site']==site['id']:break
  # keep the cursor over the building as it grows on screen
  lb=page.locator('.w3d-label').filter(has_text=site['name']).first.bounding_box()
  if lb:x,y=lb['x']+lb['width']/2,min(860,lb['y']+lb['height']+60)
 page.wait_for_timeout(900);z=page.evaluate(Z)
 assert z['site']==site['id'] and z['level'] in ('site','building'),(z,seen)
 assert 'site' in seen,'passes through the cutaway level (continuous, no jump from city to inside)'
 assert z['devicesShown']>=ndev*.6 and site['id'] in z['interiors'],z
 assert len(z['interiors'])<=4,'LOD: interiors only for nearby sites'
 assert page.get_by_role('navigation',name='Zoom level').get_by_role('button',name=site['name'][:21],exact=False).count()
 # devices are seen: name pins for the gear on the cutaway floor; hovering one shows its summary
 pins=page.locator('.w3d-pin:visible');assert pins.count()>=2,pins.count()
 pins.first.hover();found=page.evaluate('()=>window.__worldZoom&&window.__worldZoom.hover||null');assert found,'hovered pin sets the hovered device'
 page.wait_for_timeout(120);tip=page.locator('.w3d-devtip');assert tip.is_visible() and 'Role' in tip.inner_text(),tip.inner_text()
 page.screenshot(path=str(SHOTS/'wz-2-cutaway.png'))
 page.mouse.move(700,40);page.wait_for_timeout(200)
 before=page.evaluate(f'()=>{{const r={RIG};return r.getPose()}}')
 # 3. Open in Network Builder: glide + cross-fade, Builder focused on the site's devices
 page.get_by_role('button',name='Open in Network Builder',exact=True).first.click()
 page.wait_for_timeout(200);z=page.evaluate(Z);assert z is None or z.get('entering')==site['id'],z
 page.wait_for_function("()=>location.hash==='#network'||location.hash==='#datacenter'",timeout=8000);page.wait_for_timeout(900)
 crumb=page.get_by_role('navigation',name='World breadcrumb')
 ux=page.locator('main.builder .breadcrumb').filter(has=page.locator('.crumb-world'))  # UX's "You are here" trail takes over when present
 trail=crumb if crumb.is_visible() else ux.first
 assert trail.is_visible() and site['name'] in trail.inner_text() and 'World' in trail.inner_text(),'breadcrumb: World › site'
 assert 'selected and framed' in page.locator('.builder').inner_text(),'status reports the focused site'
 page.screenshot(path=str(SHOTS/'wz-3-builder.png'))
 # 4. Back to city: world 3D again, starting inside the building and pulling back out to the pose we left
 (crumb.get_by_role('button',name='← Back to city') if crumb.is_visible() else ux.first.locator('.crumb-world').first).click()
 page.wait_for_selector('canvas.w3d-canvas');page.wait_for_function("()=>location.hash==='#world'")
 page.wait_for_timeout(1800)
 after=page.evaluate(f'()=>{{const r={RIG};return r.getPose()}}')
 assert abs(after['radius']-before['radius'])<before['radius']*.05 and math.dist(after['target'],before['target'])<before['radius']*.1,(before,after)
 assert not page.get_by_role('navigation',name='World breadcrumb').count() and not page.locator('.crumb-world').count(),'crumb clears once back'
 # 5. zooming out reverses smoothly to the city level (glide ~900 ms + reveal damp ~450 ms; wait for settle under software WebGL)
 page.get_by_role('navigation',name='Zoom level').get_by_role('button',name='World',exact=True).click()
 wait_for(page,"()=>{const z=window.__worldZoom;return Boolean(z&&z.level==='city'&&z.devicesShown===0)}",6000)
 z=page.evaluate(Z);assert z['level']=='city' and z['devicesShown']==0,z
 assert not L.errors,L.errors
 b.close()
 # v50: no empty dark column beside the city (tray docked left / right), at 1280 / 1440 / 1840
 import subprocess
 from _world_fill import check_world_fills
 from _legacy import URL as _U,ROOT as _R
 _b=subprocess.run(['node','--experimental-strip-types',str(_R/'tests/world-sites-board.ts'),'--city'],capture_output=True,text=True,check=True).stdout
 check_world_fills(p,launch,_U,_b,edges=('left','right'))
print('world-zoom: ok')
