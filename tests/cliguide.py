"""v46 guided CLI (browser): ghost-text completion in the live console (Tab / → accepts), mode breadcrumbs with an
exit-to-exec chip and Ctrl+Z, the "most useful next" banner after `?`, and gentle recovery ("Did you mean …", another
vendor's syntax → this vendor's equivalent) printed under the device's own error."""
import os,re,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR',str(Path(__file__).resolve().parents[1])))
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':920},reduced_motion='reduce');L=Lab(page)
 L.load('Optics & PSU lab')
 L.tools();det=page.locator('details.workflow-more')
 if det.get_attribute('open') is None:det.locator('summary').first.click()
 page.get_by_label('Enable device hover shortcuts').check();L.tools(False)
 def hover(name):
  page.mouse.move(5,300);page.wait_for_timeout(150)
  bb=page.get_by_role('button',name=f'Select {name}',exact=True).bounding_box()
  t=page.get_by_role('toolbar',name=f'Quick tools for {name}')
  for fx,fy in [(6,.5),(.5,.6)]:
   page.mouse.move(bb['x']+(fx if fx>1 else bb['width']*fx),bb['y']+bb['height']*fy,steps=3);page.wait_for_timeout(500)
   if t.count():break
  t.wait_for(timeout=4000);return t
 hover('Leaf-1 · Nexus').get_by_role('button',name='Live manage',exact=True).click()
 drawer=page.get_by_role('region',name='Live device management');drawer.wait_for()
 cli=page.locator('#live-cli-input');crumbs=drawer.get_by_label('Where you are in the CLI');log=drawer.get_by_role('log')
 expect(crumbs).to_contain_text('exec')
 cli.fill('conf t');cli.press('Enter');expect(crumbs).to_contain_text('config')
 # ghost text + Tab
 cli.fill('int');expect(drawer.locator('.cli-ghost-rest')).to_have_text('erface');page.screenshot(path=str(OUT/'v46-ghost.png'))
 cli.press('Tab');expect(cli).to_have_value('interface')
 cli.fill('interface Ethernet1/1');cli.press('Enter');expect(crumbs).to_contain_text('interface Ethernet1/1')
 cli.fill('swithport mode access');cli.press('Enter');expect(log).to_contain_text(re.compile(r'[Dd]id you mean:? .?switchport mode access'))
 cli.fill('standby 10 ip 10.0.0.1');cli.press('Enter');expect(log).to_contain_text('That is Cisco IOS syntax')  # NX-OS: hsrp sub-mode instead
 cli.fill('?');cli.press('Enter');expect(log).to_contain_text('Most useful next')
 page.screenshot(path=str(OUT/'v46-crumbs-recovery.png'))
 cli.press('Control+z');expect(crumbs).not_to_contain_text('config');expect(crumbs).to_contain_text('exec')
 expect(drawer.locator('.cli-crumb-exit')).to_have_count(0)
 cli.fill('conf t');cli.press('Enter');drawer.locator('.cli-crumb-exit').click();expect(crumbs).not_to_contain_text('config')
 print('cliguide OK')
