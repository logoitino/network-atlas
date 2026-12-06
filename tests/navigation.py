from pathlib import Path
import os,time
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=b.new_page(viewport={'width':1440,'height':920},reduced_motion='reduce')
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(Path(os.environ.get('ATLAS_HTML',ROOT/'network-atlas-uplink-pilot.html')).resolve().as_uri())
 click=lambda label:page.get_by_role('button',name=label,exact=True).click()

 page.get_by_text('Sample, save and import',exact=True).click()
 click('Load optics & PSU lab')

 # 1. Simulate slow human mouse travel from a node across the gap onto hover menu buttons
 srv=page.get_by_role('button',name='Select Compute Node 01',exact=True)
 sb=srv.locator('rect').bounding_box()
 page.mouse.move(sb['x']+sb['width']/2,sb['y']+sb['height']/2)
 pal=page.get_by_role('toolbar',name='Quick tools for Compute Node 01')
 pal.wait_for()
 # Move slightly off the node into empty gap and pause 550ms (previously vanished at 190ms!)
 page.mouse.move(sb['x']+sb['width']/2,sb['y']-6,steps=8)
 time.sleep(0.55)
 assert pal.is_visible(),'Hover menu disappeared while aiming across gap!'
 turn_btn=pal.get_by_role('button',name='Turn 45°',exact=True)
 tb=turn_btn.bounding_box()
 page.mouse.move(tb['x']+tb['width']/2,tb['y']+tb['height']/2,steps=12)
 time.sleep(0.35)
 assert pal.is_visible()
 page.mouse.click(tb['x']+tb['width']/2,tb['y']+tb['height']/2)
 assert pal.is_visible(),'Hover menu should stay open on non-modal quick action!'
 yaw=page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices[3].yaw')
 assert yaw==45,yaw

 # 2. Open full 360-degree hardware view on a non-switch device (2U Rack Server)
 pal.get_by_role('button',name='3D view',exact=True).click()
 assert page.get_by_role('heading',name='Compute Node 01').is_visible()
 for view_name in ['Left side','Right side','Bottom view','Front view','Rear view','360° spin']:
  click(view_name)
 page.screenshot(path=str(ROOT/'pilot-360-server.png'))
 click('Return to layout')

 # 3. Pan & zoom 2D map freely and drag past old x=800 / x=60 boundaries
 click('Zoom out')
 click('Zoom out')
 ws=page.get_by_role('button',name='Select Ops Workstation',exact=True)
 wb=ws.locator('rect').bounding_box()
 page.mouse.move(wb['x']+wb['width']/2,wb['y']+wb['height']/2)
 page.mouse.down()
 page.mouse.move(25,wb['y']+wb['height']/2,steps=8)
 page.mouse.up()
 new_x=page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices[0].x')
 assert new_x<60,f'Expected unrestricted negative/wide X movement, got {new_x}'

 # Drag empty SVG grid to pan map
 page.mouse.move(700,680)
 page.mouse.down()
 page.mouse.move(520,560,steps=6)
 page.mouse.up()
 assert page.get_by_role('button',name='Reset view',exact=True).is_visible()
 click('Fit map')

 # 4. Unrestricted 3D bench side/front views, Pan mode, and WASD glide
 click('Show 3D network')
 page.locator('.network-webgl canvas').wait_for()
 for preset in ['Bench front','Left side','Right side','Rear','3D Isometric']:
  click(preset)
 click('Pan mode')
 assert page.get_by_role('button',name='Pan mode (on)',exact=True).is_visible()
 page.keyboard.press('d')
 page.keyboard.press('w')
 page.screenshot(path=str(ROOT/'pilot-3d-freedom.png'))

 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 b.close()
print('Sticky hover menus, unrestricted 2D/3D pan & zoom, side/front/bottom views, and universal 360 inspect passed')
