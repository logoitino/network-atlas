"""Toolbox / workspace chrome (ported to the v31 UI): default launch is canvas-first (tools panel closed), direct
workspace links (#network, #datacenter, #guided) and reload keep their page, the cable inspector reads a trunk link,
Escape closes the panel and returns focus to its toggle, and the guided lab keeps its own toolbox above the fold."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,URL
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1360,'height':900});L=Lab(page,hash_='')
 expect(page.get_by_role('heading',name='Network Builder')).to_be_visible()
 dock=page.get_by_role('complementary',name='Build workflow')
 expect(dock).to_have_count(0)                                   # v31: canvas first
 expect(page.get_by_role('navigation',name='Workflow steps')).to_be_visible()   # closed-panel stepper
 assert page.get_by_role('menubar',name='Builder menu').is_visible()
 L.load('VLAN trunk challenge')
 L.more('Cable inspector');page.get_by_label('Cable to inspect').select_option(index=2)
 text=page.locator('.inspect-result').inner_text()
 assert all(s in text for s in ['multimode','Carrier up','Trunk allows 10, 20','Trunk allows 20']),text
 page.get_by_label('Cable to inspect').focus();page.keyboard.press('Escape')
 expect(dock).to_have_count(0)
 assert page.get_by_role('navigation',name='Workflow steps').evaluate('e => e.contains(document.activeElement)'),'focus returns to the step that opens the panel'
 assert page.locator('.builder-diagram').is_visible()
 L.tools();assert 'Carrier up' in page.locator('.inspect-result').inner_text(),'the inspector keeps its cable'
 # the same panel is reachable from the top menu (View ▸ Workflow ▸ Workflow dock)
 L.click('Hide tools');L.menu('View','Workflow','Workflow dock');expect(dock).to_be_visible();L.click('Hide tools')
 page.goto(URL+'#datacenter');expect(page.get_by_role('heading',name='Data Center')).to_be_visible();page.reload();expect(page.get_by_role('heading',name='Data Center')).to_be_visible()
 page.goto(URL+'#guided');page.wait_for_timeout(800)
 h=page.get_by_role('heading',name='Recover the uplink.');expect(h).to_be_visible();assert h.bounding_box()['y']<200,'guided lab starts above the fold'
 expect(page.locator('#guided-toolbox')).to_be_visible();expect(page.get_by_role('complementary',name='Exercise catalog')).to_be_visible()
 L.click('Hide tools');expect(page.get_by_role('button',name='2D topology')).to_be_visible();L.click('Show tools')
 assert page.get_by_text('Abandoned test',exact=True).count()==0 and page.get_by_role('button',name='Trace request').is_visible()
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors;b.close()
print('Canvas-first launch, direct workspace links, cable inspector, Escape focus, menu-reachable tools panel and guided lab passed')
