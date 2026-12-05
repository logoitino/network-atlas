from pathlib import Path
from threading import Thread
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT/'dist'))) as server:
 Thread(target=server.serve_forever,daemon=True).start()
 with sync_playwright() as p:
  launch={'executable_path':os.environ['CHROMIUM_EXECUTABLE']} if 'CHROMIUM_EXECUTABLE' in os.environ else {}
  b=p.chromium.launch(args=args,**launch)
  for url,size in [(f'http://127.0.0.1:{server.server_port}',{'width':1440,'height':950}),((ROOT/'network-atlas-uplink-pilot.html').as_uri(),{'width':390,'height':844})]:
   page=b.new_page(viewport=size,reduced_motion='reduce');errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url))
   page.goto(url+'#guided');page.get_by_role('button',name='Trace request',exact=True).click();page.get_by_role('status').filter(has_text='stops at the access uplink').wait_for()
   page.get_by_role('button',name='Hardware',exact=True).click();page.locator('.hardware-view canvas').wait_for();assert page.locator('.hardware-view canvas').evaluate('e => e.width>0 && e.height>0 && !!e.getContext("webgl2")')
   page.get_by_role('button',name='Rear',exact=True).click();page.get_by_role('button',name='Front',exact=True).click();page.get_by_role('button',name='Inspect selected',exact=True).click();assert 'selected' in page.locator('.hardware-tools').inner_text()
   assert page.locator('#optic').is_disabled();page.get_by_role('button',name='Enter maintenance',exact=True).click();page.locator('#optic').select_option('SR');page.get_by_role('button',name='Power on chassis',exact=True).click();assert 'Uplink up' in page.locator('.badge').inner_text()
   if size['width']>1000: page.screenshot(path=str(ROOT/'pilot-3d.png'))
   page.locator('.coach').get_by_role('button',name='Console',exact=True).click();cmd=page.locator('#command');cmd.fill('show interfaces transceiver detail');cmd.press('Enter');assert '10GBASE-SR' in page.get_by_role('log').inner_text()
   page.get_by_role('button',name='Trace request',exact=True).click();page.get_by_role('heading',name='Exercise complete').wait_for();assert 'ARP request reached' in page.get_by_role('status').inner_text();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
   if url.startswith('file:'):assert not [r for r in requests if r.startswith(('https:','http:'))],requests
   if size['width']>1000: page.screenshot(path=str(ROOT/'pilot-complete.png'))
   page.get_by_role('button',name='02 · VLAN mismatch').click();assert 'Uplink up' in page.locator('.badge').inner_text()
   page.get_by_role('button',name='Trace request',exact=True).click();page.get_by_role('status').filter(has_text='despite green carrier').wait_for();assert 'VLAN 20' in page.locator('.scene-note').inner_text()
   page.get_by_role('button',name='3D hardware',exact=True).click();page.get_by_role('button',name='Inspect selected',exact=True).click();assert 'Gi1/0/1' in page.locator('.hardware-tools').inner_text()
   page.locator('.coach').get_by_role('button',name='Console',exact=True).click();cmd=page.locator('#command');cmd.fill('show vlan brief');cmd.press('Enter');assert '20    STAGING   active   Gi1/0/1' in page.get_by_role('log').inner_text()
   for c in ['configure terminal','interface Gi1/0/1','switchport access vlan 10','end','show vlan brief']:
    cmd.fill(c);cmd.press('Enter')
   assert '10    USERS     active   Gi1/0/1' in page.get_by_role('log').inner_text()
   page.get_by_role('button',name='Trace request',exact=True).click();page.get_by_role('heading',name='Exercise complete').wait_for();assert 'VLAN 10' in page.locator('.scene-note').inner_text();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
   if url.startswith('file:'):assert not [r for r in requests if r.startswith(('https:','http:'))],requests
   if size['width']>1000: page.screenshot(path=str(ROOT/'pilot-vlan.png'))
   page.close()
  b.close()
  fallback=p.chromium.launch(args=['--no-sandbox','--disable-webgl'],**launch);page=fallback.new_page();page.goto((ROOT/'network-atlas-uplink-pilot.html').as_uri()+'#guided');page.get_by_role('button',name='3D hardware').click();page.get_by_text('3D view unavailable',exact=False).wait_for();assert page.get_by_role('button',name='Enter maintenance').is_enabled();fallback.close()
 server.shutdown()
print('Hosted-style desktop and offline mobile repair; WebGL, fallback, zero offline network requests: passed')
