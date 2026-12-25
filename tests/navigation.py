"""Navigation (ported to the v31 UI): sticky opt-in hover tools survive slow aiming across the gap and run Turn 45°;
the 360° chassis view opens on a server with its presets; the 2D map zooms (folded rail), lets a device move far
past the old bounds, pans by dragging empty grid and fits again; the View menu switches 2D/3D; in the 3D bench the
shared camera rig orbits (stays above the floor), zooms to the cursor, glides with WASD/QE keys, frames with F, and
the view cube's presets drive it. Mobile width has no horizontal scroll."""
import sys,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':920},reduced_motion='reduce');L=Lab(page);click=L.click
 L.load('Optics & PSU lab')
 L.tools();det=page.locator('details.workflow-more')
 if det.get_attribute('open') is None:det.locator('summary').first.click()
 page.get_by_label('Enable device hover shortcuts').check();L.tools(False)
 # 1. slow human aim from the node across the gap onto the hover tools
 srv=page.get_by_role('button',name='Select Compute Node 01',exact=True);sb=srv.bounding_box()
 page.mouse.move(sb['x']+6,sb['y']+sb['height']/2)
 pal=page.get_by_role('toolbar',name='Quick tools for Compute Node 01');pal.wait_for()
 page.mouse.move(sb['x']+6,sb['y']-6,steps=8);time.sleep(.55)
 assert pal.is_visible(),'hover tools vanished while aiming across the gap'
 tb=pal.get_by_role('button',name='Turn 45°',exact=True).bounding_box()
 page.mouse.move(tb['x']+tb['width']/2,tb['y']+tb['height']/2,steps=12);time.sleep(.35);assert pal.is_visible()
 page.mouse.click(tb['x']+tb['width']/2,tb['y']+tb['height']/2)
 assert pal.is_visible(),'non-modal quick action keeps the tools open'
 assert L.dev('Compute Node 01').get('yaw')==45,L.dev('Compute Node 01').get('yaw')
 # 2. 360° view of a non-switch (2U server) with its camera presets on the shared rig
 pal.get_by_role('button',name='3D view',exact=True).click();page.wait_for_timeout(1200)
 expect(page.get_by_role('heading',name=__import__('re').compile('Compute Node 01'))).to_be_visible()
 for v in ['Left','Right','Bottom','Front','Rear','Spin']:page.get_by_role('button',name=v,exact=True).last.click();page.wait_for_timeout(150)
 assert L.rig(),'360° view runs on the shared camera rig'
 page.screenshot(path=str(ROOT/'pilot-360-server.png'));click('Back to workspace')
 # 3. 2D: zoom out, drag a device far left past the old bounds, pan the grid, fit
 click('Zoom out');click('Zoom out')
 ws=page.get_by_role('button',name='Select Ops Workstation',exact=True);wb=ws.bounding_box()
 page.mouse.move(wb['x']+wb['width']/2,wb['y']+wb['height']*.6);page.mouse.down();page.mouse.move(25,wb['y']+wb['height']*.6,steps=8);page.mouse.up()
 x0=L.dev('Ops Workstation')['x'];assert x0<60,f'expected unrestricted movement, got {x0}'
 vb0=page.locator('svg.builder-diagram').get_attribute('viewBox')
 # v42: Select draws a selection box on empty grid; Space held (or the Hand tool) pans
 page.keyboard.down('Space');page.wait_for_timeout(80);page.mouse.move(700,680);page.mouse.down();page.mouse.move(520,560,steps=6);page.mouse.up();page.keyboard.up('Space');page.wait_for_timeout(500)
 assert page.locator('svg.builder-diagram').get_attribute('viewBox')!=vb0,'Space + drag on empty grid pans the map'
 click('Fit map')
 # 4. 3D bench via the View menu: rig orbit (floor clamp), zoom to cursor, keys, F, view cube
 L.menu('View','3D bench');page.locator('.network-webgl canvas').wait_for();page.wait_for_timeout(1200)
 x,y,w,h=L.rig_box();cx,cy=x+w/2,y+h/2
 page.mouse.move(cx,cy);page.mouse.down()
 for k in range(30):page.mouse.move(cx,cy-12*k)
 page.mouse.up();page.wait_for_timeout(1000);r=L.rig();assert r['cam'][1]>=-1e-3 and r['phi']<=1.56,r
 # zoom: over bare floor the view closes in on what it already looks at; over a device it closes in on that device
 near=lambda a,b:max(abs(p-q) for p,q in zip(a,b))<1e-3
 r0=L.rig()
 for _ in range(2):page.mouse.move(x+w*.62,y+h*.72);page.mouse.wheel(0,-240);page.wait_for_timeout(80)
 page.wait_for_timeout(900);r1=L.rig();assert r1['dist']<r0['dist'] and near(r1['tgt'],r0['tgt']) and r1['cam'][1]>0,(r0,r1)
 pts=page.evaluate("(window.__atlas3dPorts?.()||[]).filter(p=>p.visible&&p.scene==='network')");assert pts,'sockets on screen'
 far=max(pts,key=lambda p:abs(p['x']-cx))
 for _ in range(2):page.mouse.move(far['x'],far['y']);page.mouse.wheel(0,-240);page.wait_for_timeout(80)
 page.wait_for_timeout(900);r2=L.rig();assert r2['dist']<r1['dist'] and not near(r2['tgt'],r1['tgt']) and r2['cam'][1]>0,(r1,r2)
 page.evaluate("()=>{const r=(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1);r.dom.focus()}")
 t0=L.rig()['theta']
 for k in ['ArrowRight','ArrowRight','ArrowUp']:page.keyboard.press(k);page.wait_for_timeout(120)
 page.wait_for_timeout(600);assert abs(L.rig()['theta']-t0)>1e-3,'arrows orbit'
 g0=L.rig()['tgt']
 for k in ['w','d','e']:page.keyboard.press(k);page.wait_for_timeout(120)
 page.wait_for_timeout(600);assert L.rig()['tgt']!=g0,'WASD/QE walk the camera'
 r2=L.rig();page.keyboard.press('f');page.wait_for_timeout(900);assert L.rig()!=r2,'F frames'
 cube=page.locator('.viewcube');expect(cube).to_be_visible()
 cube.get_by_role('button',name='Rear view').evaluate('e=>e.click()');page.wait_for_timeout(900)
 r=L.rig();assert r['cam'][2]-r['tgt'][2]<0,r
 cube.get_by_role('button',name='Isometric view').click();page.wait_for_timeout(600)
 page.screenshot(path=str(ROOT/'pilot-3d-freedom.png'))
 L.menu('View','2D map');page.wait_for_timeout(400);expect(page.locator('svg.builder-diagram')).to_be_visible()
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors;b.close()
print('Sticky hover tools, 360° presets, unrestricted 2D move/pan/fit, View menu, 3D rig orbit/zoom-to-cursor/keys/F and view cube passed')
