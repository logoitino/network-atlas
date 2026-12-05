from pathlib import Path
import os
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=b.new_page(viewport={'width':1400,'height':920},reduced_motion='reduce')
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto((ROOT/'network-atlas-uplink-pilot.html').as_uri())
 click=lambda label:page.get_by_role('button',name=label,exact=True).click()

 page.get_by_text('Sample, save and import',exact=True).click()
 click('Load optics & PSU lab')
 click('Path check')
 page.get_by_label('Source',exact=True).select_option(label='Ops Workstation')
 page.get_by_label('Destination',exact=True).select_option(label='Compute Node 01')
 click('Check Layer 2 path')
 assert 'Optical mismatch' in page.get_by_role('status').inner_text()

 click('Show 3D network')
 page.locator('.network-webgl canvas').wait_for()
 assert page.locator('.network-webgl canvas').evaluate('e=>!!e.getContext("webgl2")')
 click('Top map')
 click('3D Isometric')
 page.screenshot(path=str(ROOT/'pilot-3d-network.png'))

 click('Devices')
 page.get_by_label('Selected device',exact=True).select_option(label='Leaf-1 · Nexus')
 click('Inspect 3D chassis')
 assert page.get_by_role('heading',name='Nexus N9K-C93180YC-FX3').is_visible()
 click('Fo1')
 assert 'carrier down' in page.locator('.slot-inspector').inner_text()
 page.get_by_label('Transceiver module',exact=True).select_option('SR')
 assert 'carrier up' in page.locator('.slot-inspector').inner_text()
 assert 'Degraded PSU redundancy' in page.locator('.chassis-workbench .coach-inline').inner_text()

 page.locator('.slot-strip').get_by_role('button',name='PSU 2 (out)',exact=True).click()
 click('Seat PSU 2')
 assert 'Leaf-1 · Nexus healthy' in page.locator('.chassis-workbench .coach-inline').inner_text()

 page.locator('.slot-strip').get_by_role('button',name='Fan 1',exact=True).click()
 click('Pull Fan 1')
 assert 'Fan tray 1 unseated' in page.locator('.chassis-workbench .coach-inline').inner_text()
 click('Seat Fan 1')
 page.screenshot(path=str(ROOT/'pilot-chassis-workbench.png'))

 click('Return to layout')
 click('Path check')
 click('Check Layer 2 path')
 assert 'through 3 cables' in page.get_by_role('status').inner_text()

 click('Data Center')
 click('Show 3D racks')
 page.locator('.rack-webgl canvas').wait_for()
 click('Cold aisle (front)')
 click('Hot aisle (rear)')
 page.screenshot(path=str(ROOT/'pilot-dc-aisle.png'))

 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 b.close()
print('3D network bench, interactive transceiver/PSU/fan swaps, live hardware coach, and 3D rack aisles passed')
