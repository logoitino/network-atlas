"""v41 Check my setup (browser): the toolbar button, Analyze ▸ Check my setup and the C key open the docked Check panel;
a healthy lab shows the success state; a broken access VLAN shows the failing expectations with the first cause
highlighted, rings it, draws the failing hop red on the 2D map and the Diagram, offers the vendor-correct fix (Type it /
Do it for me) and Re-check ends green; "I expect…" goals live in board.goals; inside a guide the results sit in the guide
panel; "Do the rest for me" explains the real-gear steps it leaves."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))
BREAK = "(()=>{const k='network-atlas-builder-v1',b=JSON.parse(localStorage.getItem(k));const d=b.devices.find(x=>x.name==='SW1');const c=b.cables.find(c=>[c.a,c.b].some(e=>e.device===d.id)&&[c.a,c.b].some(e=>b.devices.find(x=>x.id===e.device).name==='PC1'));const p=(c.a.device===d.id?c.a:c.b).port;d.portProfiles={...(d.portProfiles||{}),[p]:{mode:'access',vlan:30}};localStorage.setItem(k,JSON.stringify(b));return c.id;})()"

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Inter-VLAN routing'); pg.wait_for_timeout(800)
        btn = pg.get_by_role('button', name=re.compile('Check my setup')); expect(btn).to_be_visible()
        # three ways in: toolbar, Analyze menu, C
        btn.click(); cp = pg.get_by_role('region', name='Check my setup'); expect(cp).to_be_visible()
        expect(cp.locator('.ck-success')).to_contain_text('Everything you expect works', timeout=6000)
        cp.get_by_role('button', name='Close Check').click(); expect(cp).to_have_count(0)
        pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Analyze', exact=True).click(); pg.locator('.menu-list').last.get_by_role('menuitem', name=re.compile('^Check my setup')).click()
        expect(cp).to_be_visible(); cp.get_by_role('button', name='Close Check').click()
        pg.locator('body').click(position={'x': 300, 'y': 700}); pg.keyboard.press('c'); expect(cp).to_be_visible(); cp.get_by_role('button', name='Close Check').click()
        # a broken access VLAN: failing list, first cause, ring, red hop
        cid = pg.evaluate(BREAK); pg.reload(); pg.wait_for_timeout(1500)
        pg.get_by_role('button', name=re.compile('Check my setup')).click(); cp = pg.get_by_role('region', name='Check my setup')
        expect(cp.locator('.ck-score')).to_contain_text('failing', timeout=6000)
        first = cp.locator('.ck-fault.first').first; expect(first).to_contain_text('First cause'); expect(first).to_contain_text('VLAN')
        expect(pg.locator('.hl-ring')).to_have_count(1, timeout=3000)
        assert 'down-cable' in (pg.locator(f'[data-cable="{cid}"] path.cable-route, path.cable-route.down-cable').first.get_attribute('class') or ''), 'failing hop drawn red'
        pre = first.locator('pre').first.inner_text(); assert 'switchport access vlan 10' in pre, pre   # vendor-correct fix (commandsFor)
        pg.screenshot(path=str(ART / 'atlas-v41-check-fail.png'))
        # the Diagram shows the failing hop red too
        L.view('diagram'); pg.wait_for_timeout(900); first.get_by_role('button', name='Show me').click(); pg.wait_for_timeout(400)
        assert pg.locator('svg.diagram-svg [data-check="fail"]').count() >= 1, 'diagram fail hop'
        # 3D: the scene gets the Check path, with the failing cable (hardware's checkPath prop)
        L.view('3d'); pg.wait_for_timeout(2500)
        cp3 = pg.evaluate("window.__atlas3dCables.check()")
        assert cp3 and cid in (cp3.get('cables') or []) and cp3.get('fail') == cid, cp3
        pg.screenshot(path=str(ART / 'atlas-v41-check-3d.png'))
        L.view('2d'); pg.wait_for_timeout(600)
        # closing Check clears the 3D path
        cp.get_by_role('button', name='Close Check').click(); L.view('3d'); pg.wait_for_timeout(1500)
        assert pg.evaluate("window.__atlas3dCables.check()") is None, 'path cleared when Check closes'
        L.view('2d'); pg.wait_for_timeout(500); pg.get_by_role('button', name=re.compile('Check my setup')).click(); cp = pg.get_by_role('region', name='Check my setup')
        first = cp.locator('.ck-fault.first').first; expect(first).to_be_visible(timeout=6000)
        # Type it: the lines go to the device's console
        first.get_by_role('button', name='Type it').click(); pg.wait_for_timeout(1200)
        expect(pg.locator('.terminal, .cli-term, [aria-label*="console" i]').first).to_be_visible()
        # Do it for me → Re-check → success
        first.get_by_role('button', name='Do it for me').click(); pg.wait_for_timeout(900)
        cp.get_by_role('button', name='Re-check everything').click(); expect(cp.locator('.ck-success')).to_contain_text('Everything you expect works', timeout=6000)
        pg.screenshot(path=str(ART / 'atlas-v41-check-ok.png'))
        # "I expect…": the learner's own goal (PC1 must NOT reach PC2) is stored in board.goals and checked instead
        cp.get_by_role('button', name='I expect…').click(); bl = cp.locator('.ck-builder')
        bl.get_by_label('Expectation').select_option('reach'); bl.get_by_label('From').select_option(label='PC1'); bl.get_by_label('To').select_option(label='PC2'); bl.get_by_label('should NOT work').check(); bl.get_by_role('button', name='Add').click(); pg.wait_for_timeout(1200)
        gs = L.board().get('goals') or []; assert len(gs) == 1 and gs[0]['goal']['kind'] == 'reach' and gs[0]['goal'].get('expect') == 'block', gs
        expect(cp.locator('.ck-score')).to_contain_text('failing', timeout=6000); expect(cp.locator('.ck-fail').first).to_contain_text('cannot reach PC2')
        cp.get_by_role('button', name=re.compile('^Remove:')).click(); pg.wait_for_timeout(1200); assert not L.board().get('goals')
        cp.get_by_role('button', name='Close Check').click()
        # inside a guide, the results sit in the guide panel
        L.menu('Learn', 'How-to guides…'); pg.get_by_role('button', name=re.compile('^Start Small office')).first.click(); pg.wait_for_timeout(1500)
        pg.locator('body').click(position={'x': 300, 'y': 700}); pg.keyboard.press('c'); pg.wait_for_timeout(1200)
        expect(pg.locator('aside.guide2 .check-panel.compact')).to_be_visible()
        # "Do the rest for me" says which real-gear steps are left
        g2 = pg.locator('aside.guide2'); g2.get_by_role('button', name='Guide options').click(); g2.get_by_role('menuitem', name='Do the rest for me').click()
        expect(L.status).to_contain_text('On real gear', timeout=20000)
        assert not L.errors, L.errors
        b.close()
    print('Check my setup: toolbar/menu/C, success state, failing list + first cause + ring + red hop (2D + Diagram), vendor fix, Type it, Do it for me, Re-check, I expect… (board.goals), guide-panel placement, real-gear status: passed')

if __name__ == '__main__':
    main()
