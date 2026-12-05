from pathlib import Path
import os,json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']);page=browser.new_page(viewport={'width':1440,'height':950});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto((ROOT/'network-atlas-uplink-pilot.html').as_uri());x=page.evaluate
 click=lambda title:page.get_by_role('button',name=title,exact=True).click()
 def select(label,value=None,**kw): page.get_by_label(label,exact=True).select_option(value,**kw)
 def devices(): return x('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices')
 click('Network Builder');assert page.get_by_text('Add your first device').is_visible()
 for role in ['workstation','switch','server']:
  select('Device type',role);click('Add device')
 a,s,z=[d['id'] for d in devices()];g=page.get_by_role('button',name='Select Workstation 1',exact=True);g.focus();g.press('ArrowRight');assert devices()[0]['x']==100
 target=g.locator('rect').bounding_box();page.mouse.move(target['x']+target['width']/2,target['y']+target['height']/2);page.mouse.down();page.mouse.move(target['x']+target['width']/2+35,target['y']+target['height']/2+32,steps=5);page.mouse.up();assert devices()[0]['x']>100
 click('Cables');select('A',a);select('A port','Cu1');select('B',s);select('B port','Cu1');click('Connect ports');assert 'Connected' in page.get_by_role('status').inner_text()
 select('A',s);select('A port','Fo1');select('B',z);select('B port','Fo1');click('Connect ports');assert 'medium must match' in page.get_by_role('status').inner_text();select('Cable medium','fiber');click('Connect ports');assert page.locator('.cable-list li').count()==2
 click('Path check');select('Source',a);select('Destination',z);click('Check Layer 2 path');assert 'through 2 cables' in page.get_by_role('status').inner_text();assert page.locator('line.verified-cable').count()==2
 page.screenshot(path=str(ROOT/'pilot-builder.png'))
 click('Data Center');click('Devices');page.get_by_text('Add a rack',exact=True).click();page.get_by_label('Rack name').fill('Rack West');click('Add rack');r=x('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).racks[0].id');select('Selected device',s);select('Rack',r);page.get_by_label('Starting rack unit').fill('12');click('Apply rack placement');assert 'Mounted' in page.get_by_role('status').inner_text();select('Selected device',z);select('Rack',r);page.get_by_label('Starting rack unit').fill('12');click('Apply rack placement');assert 'overlap' in page.get_by_role('status').inner_text();page.get_by_label('Starting rack unit').fill('6');click('Apply rack placement');assert page.get_by_role('button',name='Rack server 3',exact=True).is_visible();click('Show 3D racks');page.locator('.rack-webgl canvas').wait_for();assert page.locator('.rack-webgl canvas').evaluate('e => !!e.getContext("webgl2")');page.screenshot(path=str(ROOT/'pilot-racks.png'))
 page.get_by_text('Sample, save and import',exact=True).click();with_file=page.get_by_label('Open layout JSON');with_file.set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'{"version":99}'});page.get_by_text('Unsupported layout format',exact=False).wait_for();assert len(devices())==3
 with page.expect_download() as item:click('Download layout')
 snapshot=item.value.path().read_bytes();assert len(json.loads(snapshot)['cables'])==2
 with_file.set_input_files({'name':'layout.json','mimeType':'application/json','buffer':snapshot});click('Apply imported layout');assert len(devices())==3
 page.reload();click('Network Builder');assert len(devices())==3;assert page.locator('.builder-diagram line').count()==2
 page.set_viewport_size({'width':390,'height':844});assert x('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors;browser.close()
print('Blank canvas, drag and keyboard, typed cabling, L2 path, rack collision, 3D, export/import and persistence passed')
