from pathlib import Path
import os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
url=(ROOT/'network-atlas-uplink-pilot.html').as_uri()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox']);page=b.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url)
 click=lambda t:page.get_by_role('button',name=t,exact=True).click()
 assert page.get_by_role('heading',name='Network Builder').is_visible()
 page.get_by_text('Sample, save and import',exact=True).click();click('Load VLAN trunk challenge');click('Cable inspector');page.get_by_label('Cable to inspect').select_option(index=2)
 text=page.locator('.inspect-result').inner_text();assert all(s in text for s in ['Fiber','Carrier up','Trunk allows 10, 20','Trunk allows 20'])
 page.get_by_label('Cable to inspect').focus();page.keyboard.press('Escape');assert not page.locator('#builder-toolbox').is_visible();assert page.get_by_role('button',name='Show tools').evaluate('e => e===document.activeElement');assert page.locator('.builder-diagram').is_visible();click('Show tools');assert 'Carrier up' in page.locator('.inspect-result').inner_text()
 page.goto(url+'#datacenter');assert page.get_by_role('heading',name='Data Center').is_visible();assert page.locator('#builder-toolbox').is_visible();page.reload();assert page.get_by_role('heading',name='Data Center').is_visible()
 page.goto(url+'#guided');assert page.get_by_role('heading',name='Recover the uplink.').is_visible();assert page.locator('#guided-toolbox').is_visible();click('Hide tools');assert page.get_by_role('button',name='2D topology').is_visible();click('Show tools');assert page.get_by_text('Abandoned test',exact=True).count()==0 and page.get_by_role('button',name='Trace request').is_visible()
 page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors;b.close()
print('Direct lab links, default launch, contextual toolbox, cable inspector and Escape focus passed')
