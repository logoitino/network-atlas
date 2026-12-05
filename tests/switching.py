from pathlib import Path
import os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox']);page=browser.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto((ROOT/'network-atlas-uplink-pilot.html').as_uri())
 click=lambda title:page.get_by_role('button',name=title,exact=True).click()
 click('Network Builder');page.get_by_text('Sample, save and import',exact=True).click();click('Load VLAN trunk challenge');click('Path check');page.get_by_label('Source',exact=True).select_option(label='Workstation 1');page.get_by_label('Destination',exact=True).select_option(label='Rack server 6');click('Check Layer 2 path');assert 'Receiving trunk does not allow VLAN 10' in page.get_by_role('status').inner_text();assert len(page.get_by_role('list',name='Frame path').get_by_role('listitem').all())==2
 click('Data Center');click('Devices');page.get_by_label('Selected device').select_option(label='Ethernet switch 4');page.get_by_text('Switch port VLANs',exact=True).click();page.get_by_label('Switch port',exact=True).select_option('Fo1');page.get_by_label('Allowed VLANs',exact=True).fill('0');click('Apply port VLAN');assert '1–4094' in page.get_by_role('status').inner_text();page.get_by_label('Allowed VLANs',exact=True).fill('10, 20');click('Apply port VLAN');assert 'trunk allows 10, 20' in page.get_by_role('status').inner_text()
 click('Network Builder');click('Path check');click('Check Layer 2 path');assert 'through 3 cables' in page.get_by_role('status').inner_text();ledger=page.get_by_role('list',name='Frame path');assert '802.1Q VLAN 10' in ledger.inner_text() and ledger.inner_text().count('Passed')==3;assert page.locator('.verified-cable').count()==3;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors;browser.close()
print('Trunk challenge, blocked frame, cross-view port repair, and recovered VLAN path passed')
