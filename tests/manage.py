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
 count_devs=lambda:page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.length')

 page.get_by_text('Sample, save and import',exact=True).click()
 click('Load optics & PSU lab')
 assert count_devs()==4

 node=page.get_by_role('button',name='Select Leaf-1 · Nexus',exact=True)
 node.hover()
 palette=page.get_by_role('toolbar',name='Quick tools for Leaf-1 · Nexus')
 palette.wait_for()
 page.screenshot(path=str(ROOT/'pilot-hover-tools.png'))
 palette.get_by_role('button',name='Live manage',exact=True).click()

 drawer=page.get_by_role('region',name='Live device management')
 drawer.wait_for()
 drawer.get_by_role('button',name='Optics DOM',exact=True).click()
 assert 'LOS / mismatch' in drawer.get_by_role('log').inner_text()

 cli_in=page.locator('#live-cli-input')
 for c in ['conf t','int Fo1','transceiver sr','end','show lldp neighbors','ping Compute Node 01']:
  cli_in.fill(c)
  cli_in.press('Enter')
 log_txt=drawer.get_by_role('log').inner_text()
 assert 'Leaf-2 · QFX' in log_txt and '100 percent' in log_txt
 page.screenshot(path=str(ROOT/'pilot-live-manage.png'))
 click('Close live console')

 ws=page.get_by_role('button',name='Select Ops Workstation',exact=True)
 ws.hover()
 ws_pal=page.get_by_role('toolbar',name='Quick tools for Ops Workstation')
 ws_pal.wait_for()
 ws_pal.get_by_role('button',name='Delete',exact=True).click()
 assert count_devs()==3
 click('Undo delete')
 assert count_devs()==4

 ws.focus()
 page.keyboard.press('Delete')
 assert count_devs()==3
 click('Undo delete')
 assert count_devs()==4

 click('Add device')
 assert count_devs()==5
 NEW=page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.at(-1).name')  # v30: tray devices get model-based hostnames
 sw_new=page.get_by_role('button',name=f'Select {NEW}',exact=True)
 sw_new.hover()
 page.get_by_role('toolbar',name=f'Quick tools for {NEW}').get_by_role('button',name='Quick link',exact=True).click()
 node.hover()
 page.get_by_role('toolbar',name='Quick tools for Leaf-1 · Nexus').get_by_role('button',name='Link here',exact=True).click()
 assert f'Linked {NEW}' in page.get_by_role('status').inner_text()

 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 b.close()
print('Hover quick-tools, live CLI/telemetry management, instant delete + undo, keyboard delete, and quick link passed')
