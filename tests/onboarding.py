"""v40 first-day experience (browser): the start screen's three doors; "I'm new" gives the beginner view (fewer menus,
tray categories and workspaces) and a guided first run that teaches by doing — add a switch and two computers, cable
them, address them (or "Fill them in for me"), ping — each step ticking from what the learner actually did; finishing
unlocks more tools and shows the progression ladder; "Show everything" opens the whole app; "I'm an engineer" starts
with everything. Learn's content in its homes: Day one in the guide panel, Learning path and Protocol Lab under Learn, Why? chips."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def menus(pg): return pg.locator('[role=menubar] > .menu-top > button').all_inner_texts()

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg, 'start'); pg.set_default_timeout(8000)
        ss = pg.get_by_role('dialog', name='Welcome to Network Atlas'); expect(ss).to_be_visible()
        for t in ["I'm new to networking", 'I know some', "I'm an engineer"]: expect(ss.get_by_role('button', name=re.compile('^' + re.escape(t)))).to_be_visible()
        pg.screenshot(path=str(ART / 'atlas-v40-start.png'))
        ss.get_by_role('button', name=re.compile("^I'm new to networking")).click(); pg.wait_for_timeout(1200)
        expect(ss).to_have_count(0)
        # beginner view: the essentials only
        assert menus(pg) == ['File', 'Edit', 'View', 'Learn'], menus(pg)
        assert pg.locator('nav.workspaces > button:not(.ws-more)').all_inner_texts() == ['Network Builder']
        expect(pg.locator('nav.workspaces > .ws-more')).to_be_visible()  # v49: the tucked-away workspaces are one visible click away
        cats = pg.locator('.tray-cats button').evaluate_all("bs=>bs.map(b=>b.getAttribute('aria-label'))")
        assert 'OCP / Open DC' not in cats and 'Meta DC' not in cats and 'Switches' in cats and 'End devices' in cats and 'Connections' in cats, cats
        assert pg.evaluate("localStorage.getItem('network-atlas-level')") == 'beginner'
        # "I'm new" goes straight into Day one, lesson 1, in the guide panel
        g2 = pg.locator('aside.guide2'); expect(g2).to_be_visible(); expect(g2.locator('.g2-kicker')).to_have_text('Day one'); expect(g2).to_contain_text('What is a network')
        expect(g2.locator('.g2-why').first).to_be_visible()  # the step's why (learn's text; Why? chips appear when the step has topics)
        pg.screenshot(path=str(ART / 'atlas-v40-dayone.png'))
        g2.get_by_role('button', name='Guide options').click(); g2.get_by_role('menuitem', name='Do the rest for me').click(); pg.wait_for_timeout(2500)
        assert 'network' in (pg.evaluate("JSON.parse(localStorage.getItem('network-atlas-progress-v1')||'{}')").get('learn') or {}).get('dayOne', []), 'Day one lesson 1 recorded'
        g2.get_by_role('button', name='Guide options').click(); g2.get_by_role('menuitem', name='Close guide').click(); pg.wait_for_timeout(400)
        # the persistent next step follows learn's ladder
        pill = pg.locator('.ladder-pill'); expect(pill).to_be_visible(); expect(pill).to_contain_text('Next: Cables and ports')
        pg.locator('.ladder-pill-more').click(); ladder = pg.get_by_role('region', name='Your path'); expect(ladder).to_be_visible()
        pg.screenshot(path=str(ART / 'atlas-v40-ladder.png'))
        ladder.get_by_role('button', name='Show everything').click(); pg.wait_for_timeout(300)
        assert 'World' in pg.locator('nav.workspaces > button').all_inner_texts() and 'Simulate' in menus(pg)
        ladder.get_by_role('button', name='See the whole path').click(); lp = pg.get_by_role('region', name='Learning path'); expect(lp).to_be_visible(); expect(lp).to_contain_text('Day one')
        lp.get_by_role('button', name='Close learning path').click(); pg.wait_for_timeout(300)
        # the header's Learn ▾ reaches the same homes
        pg.locator('.learn-menu > button').click(); pg.wait_for_timeout(200); pg.locator('.learn-pop button', has_text='Learning path').click(); pg.wait_for_timeout(400)
        expect(pg.get_by_role('region', name='Learning path')).to_be_visible(); pg.get_by_role('button', name='Close learning path').click(); pg.wait_for_timeout(300)
        # Learn ▸ Protocol Lab: run every option, try one on the map
        L.menu('Learn', 'Protocol Lab — which protocol and why?…'); lab = pg.get_by_role('region', name='Protocol lab'); expect(lab).to_be_visible()
        lab.locator('button.primary').first.click(); pg.wait_for_timeout(800); n0 = len(L.board()['devices'])
        lab.get_by_role('button', name='Try on the map').first.click(); pg.wait_for_timeout(800)
        expect(lab).to_have_count(0); assert len(L.board()['devices']) >= 2; expect(L.status).to_contain_text('Protocol Lab')
        # Why? chips in the inspector (and the port card)
        dev = next(d for d in L.board()['devices'] if d['kind'] in ('router', 'switch', 'workstation', 'server'))
        L.select_device(dev['name']); pg.wait_for_timeout(300); pg.locator('.sel-toolbar button', has_text='Configure').first.click(); pg.wait_for_timeout(500)
        chips = pg.locator('.insp-why .why-chip')
        if chips.count(): chips.first.locator('summary').click(); expect(chips.first.locator('p').first).to_be_visible()
        # "I know some": the short app first run (add, cable, address, ping) — each step ticks from what the learner did
        p3 = b.new_page(viewport={'width': 1440, 'height': 900}); L3 = Lab(p3, 'start'); p3.set_default_timeout(8000)
        p3.get_by_role('button', name=re.compile('^I know some')).click(); p3.wait_for_timeout(900)
        assert p3.evaluate("localStorage.getItem('network-atlas-level')") == 'intermediate' and 'Simulate' in menus(p3)
        fr = p3.get_by_role('region', name='First run'); expect(fr).to_contain_text('1 of 6')
        fr.get_by_role('button', name='Got it').click(); expect(fr.locator('h3')).to_have_text('Drag a switch onto the map')
        p3.locator('.device-tray .dtray-tile').first.click(); expect(fr.locator('h3')).to_have_text('Now add two computers', timeout=5000)
        p3.get_by_role('tab', name='End devices').click(); p3.wait_for_timeout(200)
        p3.locator('.device-tray .dtray-tile').first.click(); p3.wait_for_timeout(400); p3.locator('.device-tray .dtray-tile').first.click()
        expect(fr.locator('h3')).to_have_text('Connect them with cables', timeout=5000)
        bd = L3.board(); sw = next(d for d in bd['devices'] if d['kind'] == 'switch'); pcs = [d for d in bd['devices'] if d['kind'] != 'switch']
        def cable(a, b_):
            s1 = p3.locator(f'[data-port="{a}"] .port-hit').bounding_box(); s2 = p3.locator(f'[data-port="{b_}"] .port-hit').bounding_box()
            p3.mouse.move(s1['x'] + s1['width'] / 2, s1['y'] + s1['height'] / 2); p3.mouse.down()
            p3.mouse.move(s2['x'] + s2['width'] / 2, s2['y'] + s2['height'] / 2, steps=8); p3.mouse.up(); p3.wait_for_timeout(300)
        swp = p3.locator(f'[data-device="{sw["id"]}"] [data-port]').evaluate_all("es=>es.map(e=>e.getAttribute('data-port'))")
        for i, pc in enumerate(pcs):
            pp = p3.locator(f'[data-device="{pc["id"]}"] [data-port]').first.get_attribute('data-port'); cable(pp, swp[i])
        expect(fr.locator('h3')).to_have_text('Give each computer an address', timeout=5000)
        fr.get_by_role('button', name='Fill them in for me').click(); expect(fr.locator('h3')).to_have_text('Send a ping', timeout=5000)
        p3.locator(f'[data-device="{pcs[0]["id"]}"]').first.click(button='right'); p3.wait_for_timeout(300)
        cm = p3.locator('.context-menu'); cm.get_by_role('menuitem', name=re.compile('^Ping from here to')).click(); p3.wait_for_timeout(200)
        cm.get_by_role('menuitem', name=re.compile(re.escape(pcs[1]['name']))).click(); p3.wait_for_timeout(1500)
        expect(L3.status).to_contain_text('Successful'); expect(fr).to_have_count(0, timeout=5000)
        expect(p3.get_by_role('region', name='Your path')).to_be_visible()
        p3.screenshot(path=str(ART / 'atlas-v40-firstrun-done.png'))
        # "I'm an engineer": everything from the start, no first run
        p2 = b.new_page(viewport={'width': 1440, 'height': 900}); L2 = Lab(p2, 'start'); p2.set_default_timeout(8000)
        p2.get_by_role('button', name=re.compile("^I'm an engineer")).click(); p2.wait_for_timeout(800)
        assert 'Simulate' in menus(p2) and 'Labs' in menus(p2); expect(p2.get_by_role('region', name='First run')).to_have_count(0)
        assert p2.evaluate("localStorage.getItem('network-atlas-level')") == 'expert'
        # motion: changes of view cross-fade through the View Transitions API (instant with reduced motion)
        p4 = b.new_page(viewport={'width': 1280, 'height': 800})
        p4.add_init_script("try{localStorage.setItem('network-atlas-tour-done','1')}catch(e){};Object.defineProperty(Navigator.prototype,'webdriver',{get:()=>false});(()=>{const o=Document.prototype.startViewTransition;window.__vt=0;if(o)Document.prototype.startViewTransition=function(cb){window.__vt++;return o.call(this,cb);};})()")
        L4 = Lab(p4); p4.set_default_timeout(8000); L4.load('Inter-VLAN routing'); p4.wait_for_timeout(500)
        p4.get_by_label('Workspace view', exact=True).select_option('diagram'); p4.wait_for_timeout(700)
        assert p4.evaluate('window.__vt') >= 1, 'view change uses a view transition'; expect(p4.locator('svg.diagram-svg')).to_be_visible()
        p4.emulate_media(reduced_motion='reduce'); n = p4.evaluate('window.__vt')
        p4.get_by_label('Workspace view', exact=True).select_option('2d'); p4.wait_for_timeout(400); assert p4.evaluate('window.__vt') == n, 'reduced motion: instant'
        assert not L.errors and not L2.errors and not L3.errors, (L.errors, L2.errors, L3.errors)
        b.close()
    print('Onboarding: start screen; I\'m new → beginner view + Day one in the guide panel (Why? chips); next-step pill/path card; Show everything; Learning path; Protocol Lab (run, try on map); inspector Why?; I know some → app first run (add, cable, address, ping); engineer door: passed')

if __name__ == '__main__':
    main()
