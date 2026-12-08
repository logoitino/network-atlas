"""v40 first-day experience (browser): the start screen's three doors; "I'm new" gives the beginner view (fewer menus,
tray categories and workspaces) and a guided first run that teaches by doing — add a switch and two computers, cable
them, address them (or "Fill them in for me"), ping — each step ticking from what the learner actually did; finishing
unlocks more tools and shows the progression ladder; "Show everything" opens the whole app; "I'm an engineer" starts
with everything. Learn's homes: Day-one lessons and Protocol Lab under Learn, Why? chips in the inspector."""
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
        ss.get_by_role('button', name=re.compile("^I'm new to networking")).click(); pg.wait_for_timeout(900)
        expect(ss).to_have_count(0)
        # beginner view: the essentials only
        assert menus(pg) == ['File', 'Edit', 'View', 'Learn'], menus(pg)
        assert pg.locator('nav.workspaces > button').all_inner_texts() == ['Network Builder']
        cats = pg.locator('.tray-cats button').evaluate_all("bs=>bs.map(b=>b.getAttribute('aria-label'))")
        assert 'Meta DC' not in cats and 'Switches' in cats and 'End devices' in cats and 'Connections' in cats, cats
        assert pg.evaluate("localStorage.getItem('network-atlas-level')") == 'beginner'
        # the guided first run
        fr = pg.get_by_role('region', name='First run'); expect(fr).to_contain_text('1 of 6')
        fr.get_by_role('button', name='Got it').click(); expect(fr.locator('h3')).to_have_text('Drag a switch onto the map')
        pg.locator('.device-tray .dtray-tile').first.click(); expect(fr.locator('h3')).to_have_text('Now add two computers', timeout=5000)
        pg.get_by_role('tab', name='End devices').click(); pg.wait_for_timeout(200)
        pg.locator('.device-tray .dtray-tile').first.click(); pg.wait_for_timeout(400); pg.locator('.device-tray .dtray-tile').first.click()
        expect(fr.locator('h3')).to_have_text('Connect them with cables', timeout=5000)
        bd = L.board(); sw = next(d for d in bd['devices'] if d['kind'] == 'switch'); pcs = [d for d in bd['devices'] if d['kind'] != 'switch']
        def cable(a, b_):
            s1 = pg.locator(f'[data-port="{a}"] .port-hit').bounding_box(); s2 = pg.locator(f'[data-port="{b_}"] .port-hit').bounding_box()
            pg.mouse.move(s1['x'] + s1['width'] / 2, s1['y'] + s1['height'] / 2); pg.mouse.down()
            pg.mouse.move(s2['x'] + s2['width'] / 2, s2['y'] + s2['height'] / 2, steps=8); pg.mouse.up(); pg.wait_for_timeout(300)
        swp = pg.locator(f'[data-device="{sw["id"]}"] [data-port]').evaluate_all("es=>es.map(e=>e.getAttribute('data-port'))")
        for i, pc in enumerate(pcs):
            pp = pg.locator(f'[data-device="{pc["id"]}"] [data-port]').first.get_attribute('data-port'); cable(pp, swp[i])
        assert len(L.board()['cables']) == 2, L.board()['cables']
        expect(fr.locator('h3')).to_have_text('Give each computer an address', timeout=5000)
        fr.get_by_role('button', name='Fill them in for me').click()
        expect(fr.locator('h3')).to_have_text('Send a ping', timeout=5000)
        pg.locator(f'[data-device="{pcs[0]["id"]}"]').first.click(button='right'); pg.wait_for_timeout(300)
        cm = pg.locator('.context-menu'); cm.get_by_role('menuitem', name=re.compile('^Ping from here to')).click(); pg.wait_for_timeout(200)
        cm.get_by_role('menuitem', name=re.compile(re.escape(pcs[1]['name']))).click(); pg.wait_for_timeout(1500)
        expect(L.status).to_contain_text('Successful')
        expect(fr).to_have_count(0, timeout=5000)
        # finishing unlocks more tools and shows the ladder with its next step
        assert 'Simulate' in menus(pg) and 'Analyze' in menus(pg), menus(pg)
        ladder = pg.get_by_role('region', name='Your path'); expect(ladder).to_be_visible(); expect(ladder.locator('li.done')).to_contain_text('Learn the app')
        expect(ladder.locator('li.now')).to_contain_text('Home network')
        pg.screenshot(path=str(ART / 'atlas-v40-ladder.png'))
        ladder.get_by_role('button', name='Show everything').click(); pg.wait_for_timeout(300)
        assert 'World' in pg.locator('nav.workspaces > button').all_inner_texts()
        ladder.get_by_role('button', name='Fold your path').click(); expect(pg.locator('.ladder-pill')).to_contain_text('Next: Home network')
        # learn's homes: Why? chips, Day-one lessons and Protocol Lab appear once learn registers them
        pg.evaluate("""(()=>{const s=window.__atlasLearnSlots;s.registerWhy(c=>c.device?{title:'Why configure?',why:'Settings decide what the device does with each frame.',layer:2}:null);
          s.registerDayOne([{id:'what',title:'What is a network?',summary:'Things that talk over links',minutes:2,cards:[{title:'Links',body:'A cable or radio joins two devices.'},{title:'Addresses',body:'Each device has an address.'}]}]);
          s.registerProtocolLab(()=> 'Protocol lab body');})()""")
        L.select_device(sw['name']); pg.wait_for_timeout(300); pg.locator('.sel-toolbar button', has_text='Configure').first.click(); pg.wait_for_timeout(500)
        chip = pg.locator('.why-chip').first; expect(chip).to_be_visible(); chip.click(); expect(pg.locator('.why-pop')).to_contain_text('Settings decide')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        L.menu('Learn', 'Day-one lessons…'); d1 = pg.get_by_role('region', name='Day-one lessons') if False else pg.locator('.learn-host.dayone'); expect(d1).to_be_visible()
        d1.get_by_role('button', name=re.compile('What is a network')).click(); expect(d1).to_contain_text('A cable or radio'); d1.get_by_role('button', name='Next').click(); d1.get_by_role('button', name='Done').click()
        assert pg.evaluate("JSON.parse(localStorage.getItem('atlas.dayone.done'))") == ['what']
        d1.get_by_role('button', name='Close day-one lessons').click()
        L.menu('Learn', 'Protocol Lab — which protocol and why?…'); expect(pg.locator('.learn-host.protolab')).to_contain_text('Protocol lab body')
        # "I'm an engineer": everything from the start, no first run
        p2 = b.new_page(viewport={'width': 1440, 'height': 900}); L2 = Lab(p2, 'start'); p2.set_default_timeout(8000)
        p2.get_by_role('button', name=re.compile("^I'm an engineer")).click(); p2.wait_for_timeout(800)
        assert 'Simulate' in menus(p2) and 'Labs' in menus(p2); expect(p2.get_by_role('region', name='First run')).to_have_count(0)
        assert p2.evaluate("localStorage.getItem('network-atlas-level')") == 'expert'
        assert not L.errors and not L2.errors, (L.errors, L2.errors)
        b.close()
    print('Onboarding: start screen, beginner view, first run (add, cable, address, ping), unlock + ladder, Show everything, Why? chip, Day-one + Protocol Lab homes, engineer door: passed')

if __name__ == '__main__':
    main()
