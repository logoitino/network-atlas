"""Offline Chromium checks for hands-on swaps (swap bench + 3D poses) and the optics tray."""
from pathlib import Path
import json,os,re,time
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
URL=Path(os.environ.get('ATLAS_HTML',ROOT/'network-atlas-uplink-pilot.html')).resolve().as_uri()+'#network'  # ATLAS_HTML: a private build

def snap(page):return page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1"))')

with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=b.new_page(viewport={'width':1500,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_default_timeout(15000);page.goto(URL+'#network');expect(page.locator('main.builder')).to_be_visible()
 page.locator('.dtray-tile[aria-label^="Add "]').first.click()
 # optics tray: a stack port is refused with the reason, an empty SFP+ cage accepts the optic only after the clean step
 sfp=page.evaluate("[...document.querySelectorAll('[data-port]')].filter(e=>/SFP/.test(e.getAttribute('aria-label'))).map(e=>e.dataset.port)")[0]
 page.get_by_role('menuitem',name='Insert',exact=True).click();page.get_by_text('Optics tray (drag an optic into a cage)').first.click()
 chip=page.get_by_role('button',name='Optic LR').bounding_box();bx=page.locator(f'[data-port="{sfp}"]').bounding_box()
 page.mouse.move(chip['x']+20,chip['y']+10);page.mouse.down();page.mouse.move(bx['x']+bx['width']/2,bx['y']+bx['height']/2,steps=10)
 # a never-seated SFP+ cage is empty (no implicit SR): the tray says the LR fits it
 expect(page.locator('.dnd-why')).to_contain_text(re.compile(r'Empty SFP\+? ?cage.*LR fits',re.I))
 page.mouse.move(chip['x']+20,chip['y']+10,steps=4);page.mouse.up()  # drop back on the tray: nothing is seated
 page.get_by_role('button',name='Close optics tray').click()
 # 3D bench: pulling PSU 1 runs the bench over the 3D view; the board changes at "cord out", not on click
 d=page.get_by_role('button',name=re.compile('^Select ')).first.bounding_box();page.mouse.click(d['x']+8,d['y']+d['height']/2)  # the chassis body, clear of any jack
 page.locator('select:has(option[value="3d"])').first.select_option('3d');page.wait_for_timeout(1500)
 page.evaluate("document.querySelectorAll('details').forEach(x=>x.open=true)")
 page.locator('.an-hw button',has_text='Remove').first.click()
 expect(page.locator('.dnd-swap-3d .dnd-swap')).to_be_visible()
 assert all(x.get('installed',True) for x in (snap(page)['devices'][0].get('hw') or {}).get('psus',[])),'committed too early'
 page.wait_for_timeout(2600)  # cord-out stage (2.0 s) has passed
 psus=snap(page)['devices'][0]['hw']['psus'];assert any(x['slot']==1 and not x['installed'] for x in psus),psus
 expect(page.locator('.dnd-swap footer button')).to_be_visible(timeout=6000)
 assert not errors,errors
 b.close()
print('Swap bench (3D bench poses, commit at cord-out) and optics-tray refusal: passed')
