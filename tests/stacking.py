from pathlib import Path
import os
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=b.new_page(viewport={'width':1440,'height':920},reduced_motion='reduce')
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto((ROOT/'network-atlas-uplink-pilot.html').as_uri())
 click=lambda label:page.get_by_role('button',name=label,exact=True).click()

 assert page.evaluate('document.querySelector("main.builder.full-lab").clientWidth >= innerWidth - 20')
 assert page.evaluate('getComputedStyle(document.querySelector("main.builder .toolbox")).position === "absolute"')

 page.get_by_text('Sample, save and import',exact=True).click()
 click('Load stacked lab & rack')
 click('Path check')
 page.get_by_label('Source',exact=True).select_option(label='Admin Desk')
 page.get_by_label('Destination',exact=True).select_option(label='App Node 2')
 click('Check Layer 2 path')
 assert '2 cables and 2 stack backplane hops' in page.get_by_role('status').inner_text()

 click('Stack')
 page.get_by_label('Device to stack',exact=True).select_option(label='Stack-3 · Top')
 assert 'Tier 3 · Stack-3 · Top' in page.locator('.stack-order-card').inner_text()
 click('Create & stack +1 above')
 assert 'Tier 4' in page.locator('.stack-order-card').inner_text()

 click('Guide')
 assert 'Physical vs. logical stacking' in page.locator('.guide-notes').inner_text()

 click('Show 3D network')
 page.locator('.network-webgl canvas').wait_for()
 page.screenshot(path=str(ROOT/'pilot-stacked-3d.png'))

 click('Data Center')
 click('Show 3D racks')
 page.locator('.rack-webgl canvas').wait_for()
 click('Hot aisle (rear)')
 page.screenshot(path=str(ROOT/'pilot-stacked-rack.png'))

 click('Hide tools')
 assert not page.locator('#builder-toolbox').is_visible()
 click('Show tools')

 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 b.close()
print('Full-viewport lab, overlay toolboxes, bench/rack stacking, and switch stack backplane passed')
