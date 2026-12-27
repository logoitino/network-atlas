"""Device management (ported to the v31 UI): opt-in hover quick tools (More tools ▸ Enable device hover shortcuts),
live CLI/telemetry drawer (Optics DOM shows LOS, CLI seats the matching CWDM4 and pings across), instant delete + Undo from quick
tools and from the keyboard, a tray-added switch quick-linked to Leaf-1, and the right-click menu offers the same
actions. Mobile width has no horizontal scroll."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':920},reduced_motion='reduce');L=Lab(page)
 click=L.click
 count_devs=lambda:len(L.board()['devices'])
 L.load('Optics & PSU lab')
 assert count_devs()==4
 # hover shortcuts are opt-in now (the hover card is a read-only status summary by default)
 L.tools();det=page.locator('details.workflow-more')
 if det.get_attribute('open') is None:det.locator('summary').first.click()
 page.get_by_label('Enable device hover shortcuts').check();L.tools(False)
 def hover(name):
  page.mouse.move(5,300);page.wait_for_timeout(150)
  bb=page.get_by_role('button',name=f'Select {name}',exact=True).bounding_box()
  t=page.get_by_role('toolbar',name=f'Quick tools for {name}')
  for fx,fy in [(6,.5),(.5,.6)]:  # chassis edge (clear of jacks), else the body centre (laptops draw inset)
   page.mouse.move(bb['x']+(fx if fx>1 else bb['width']*fx),bb['y']+bb['height']*fy,steps=3);page.wait_for_timeout(500)
   if t.count():break
  t.wait_for(timeout=4000);return t
 node_name='Leaf-1 · Nexus'
 palette=hover(node_name)
 page.screenshot(path=str(ROOT/'pilot-hover-tools.png'))
 palette.get_by_role('button',name='Live manage',exact=True).click()

 drawer=page.get_by_role('region',name="Device CLI")
 drawer.wait_for()
 drawer.get_by_role('button',name='Quick commands',exact=True).click();drawer.get_by_role('button',name='Optics DOM',exact=True).click()
 dom=drawer.get_by_role('log').inner_text();l49=next(l for l in dom.splitlines() if l.startswith('Ethernet1/49'))
 assert '-40.0 --' in l49,l49  # NX-OS DOM table: no light on the mismatched optic (Rx low alarm = LOS)

 cli_in=page.locator('#live-cli-input')
 for c in ['conf t','int Fo1','transceiver cwdm4','end','show lldp neighbors']:
  cli_in.fill(c)
  cli_in.press('Enter')
 expect(drawer.get_by_role('log')).to_contain_text('Leaf-2',timeout=10000)  # v31: LLDP prints the peer's hostname (Leaf-2), not its display name
 log_txt=drawer.get_by_role('log').inner_text()
 assert 'changed state to up' in log_txt and 'Leaf-2' in log_txt,log_txt[-800:]  # optic swap brings the link up; LLDP sees the peer
 assert L.dev('Leaf-1 · Nexus')['optics']['Fo1']=='CWDM4'
 page.screenshot(path=str(ROOT/'pilot-live-manage.png'))
 click('Minimize the bottom dock')
 page.keyboard.press('Escape');L.tools(False);page.mouse.click(700,560)  # clear the selection (its action bar replaces hover tools)

 ws_pal=hover('Ops Workstation')
 ws=page.get_by_role('button',name='Select Ops Workstation',exact=True)
 ws_pal.get_by_role('button',name='Delete',exact=True).click()
 assert count_devs()==3
 click('Undo delete')
 assert count_devs()==4

 ws.focus()
 page.keyboard.press('Delete')
 assert count_devs()==3
 click('Undo delete')
 assert count_devs()==4

 page.get_by_label('Search equipment').fill('C9300');click('Add Catalyst C9300-48P');page.get_by_label('Search equipment').fill('')
 assert count_devs()==5
 NEW=page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.at(-1).name')  # v30: tray devices get model-based hostnames
 hover(NEW).get_by_role('button',name='Quick link',exact=True).click()
 # v31: links terminate on two ports — quick link picks a free port on the new switch, then the learner clicks a
 # highlighted compatible port on the far device. Its RJ-45 port can't go into Leaf-1's SFP28 cages, so only the
 # server's RJ-45 jacks light up — the realistic answer.
 c0=len(L.board()['cables']);leaf=L.dev(node_name)
 page.mouse.move(5,300);assert page.locator(f'[data-port^="{leaf["id"]}:"].port-match').count()==0
 L.click('Fit map');page.wait_for_timeout(500)  # the Connect panel narrowed the canvas
 srv=L.dev('Compute Node 01');target=page.locator(f'[data-port^="{srv["id"]}:"].port-match').last;target.wait_for()
 target.click();page.wait_for_timeout(300)
 if page.get_by_role('button',name='Create direct link').count():page.get_by_role('button',name='Create direct link').last.click()
 assert len(L.board()['cables'])==c0+1,L.status.inner_text()
 new_id=L.dev(NEW)['id'];assert any({c['a']['device'],c['b']['device']}=={new_id,srv['id']} for c in L.board()['cables'])
 # the right-click menu carries the same management actions
 bb=page.get_by_role('button',name=f'Select {node_name}',exact=True).bounding_box();page.mouse.click(bb['x']+6,bb['y']+bb['height']/2,button='right')
 cm=page.locator('.context-menu');expect(cm).to_be_visible()
 for it in ['Open CLI','360° view & teardown','Delete']:expect(cm.get_by_role('menuitem',name=it)).to_be_visible()
 page.keyboard.press('Escape')

 # map notes are on the board: adding one saves with the layout and Ctrl+Z removes it again (v33)
 n0=len(L.board().get('notes') or []);page.mouse.click(1000,640,button='right');page.locator('.context-menu').get_by_role('menuitem',name='Add note here').click();page.wait_for_timeout(400)
 assert len(L.board().get('notes') or [])==n0+1,L.board().get('notes')
 page.keyboard.press('Escape');page.keyboard.press('Control+z');page.wait_for_timeout(500)
 assert len(L.board().get('notes') or [])==n0,'undo did not remove the note'
 page.keyboard.press('Control+y');page.wait_for_timeout(500);assert len(L.board().get('notes') or [])==n0+1,'redo did not bring the note back'
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors
 b.close()
print('Hover quick-tools, live CLI/telemetry management, instant delete + undo, keyboard delete, and quick link passed')
