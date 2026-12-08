"""v43 Explain this + Events view (browser): a console line shows a "?" on hover that opens the Explain card (title,
severity, meaning at the learner's level, causes, next commands with Type it, Fix when there is one); Alt+E explains the
hovered line; the Events dock tab lists the engine's vendor-formatted events (time, device, severity chip, kind) with
filters, a click shows the device / port on the map, and each line has Explain."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Campus core / access'); pg.wait_for_timeout(900)
        sw = next(d for d in L.board()['devices'] if d['name'] == 'access-1')
        pg.locator(f'[data-device="{sw["id"]}"]').first.click(button='right'); pg.wait_for_timeout(300)
        pg.locator('.context-menu').get_by_role('menuitem', name='Open CLI').click(); pg.wait_for_timeout(1000)
        inp = pg.get_by_placeholder(re.compile('Type a command'))
        for c in ['enable', 'configure terminal', 'interface Gi1/0/1', 'shutdown', 'end']:
            inp.fill(c); inp.press('Enter'); pg.wait_for_timeout(300)
        pg.wait_for_timeout(1200)
        line = pg.locator('.cli-log-wrap .hl-line', has_text=re.compile('%LINK|%LINEPROTO|changed state')).last
        expect(line).to_be_visible()
        line.hover(); pg.wait_for_timeout(250); hot = pg.locator('.explain-hot'); expect(hot).to_be_visible()
        hot.click(); card = pg.get_by_role('dialog', name='Explain this'); expect(card).to_be_visible()
        expect(card.locator('.ex-sev')).to_contain_text(re.compile('notice|error|warning|informational'))
        expect(card.locator('.ex-meaning')).not_to_be_empty()
        pg.screenshot(path=str(ART / 'atlas-v43-explain-console.png'))
        nxt = card.locator('.ex-next button')
        if nxt.count(): nxt.first.click(); pg.wait_for_timeout(600)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150); expect(card).to_have_count(0)
        # Alt+E on the hovered line
        line.hover(); pg.wait_for_timeout(200); pg.keyboard.press('Alt+e'); expect(pg.get_by_role('dialog', name='Explain this')).to_be_visible(); pg.keyboard.press('Escape')
        # Events view: the engine's events with severity chips, filters, click → map, Explain per line
        L.menu('View', 'Event log') if False else None
        pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Simulate', exact=True).click()
        pg.locator('.menu-list').last.get_by_role('menuitem', name=re.compile('^Event log')).click(); pg.wait_for_timeout(600)
        rows = pg.locator('.ev-list tbody tr'); expect(rows.first).to_be_visible(timeout=6000)
        expect(pg.locator('.ev-list .ev-sev').first).to_be_visible()
        pg.get_by_label('Severity').select_option('3'); pg.wait_for_timeout(200); n3 = rows.count(); pg.get_by_label('Severity').select_option('7'); assert rows.count() >= n3
        r0 = rows.filter(has_text=re.compile('Gi1/0/1|GigabitEthernet1/0/1')).first
        r0.click(); pg.wait_for_timeout(700); expect(pg.locator('.hl-ring')).to_have_count(1)
        r0.get_by_role('button', name=re.compile('^Explain')).click(); expect(pg.get_by_role('dialog', name='Explain this')).to_be_visible()
        pg.screenshot(path=str(ART / 'atlas-v43-events-explain.png'))
        # v41 QA P2 (1280×720): live-management port strip + quick commands keep their height; inspector tabs wrap inside the panel
        p2 = b.new_page(viewport={'width': 1280, 'height': 720}); L2 = Lab(p2); p2.set_default_timeout(8000); L2.load('Dual ISP · HSRP · EtherChannel campus'); p2.wait_for_timeout(700)
        a1 = next(d for d in L2.board()['devices'] if d['name'] == 'A-SW1'); p2.locator(f'[data-device="{a1["id"]}"]').first.click(button='right'); p2.wait_for_timeout(300)
        p2.locator('.context-menu').get_by_role('menuitem', name='Open CLI').click(); p2.wait_for_timeout(1000)
        assert p2.locator('.live-port-strip').bounding_box()['height'] >= 30 and p2.locator('.live-cli-chips').bounding_box()['height'] >= 26
        assert p2.evaluate("Math.max(...[...document.querySelectorAll('.dock-inspector .inspector-bar > *')].map(e=>e.getBoundingClientRect().right))") <= 1280
        p2.close()
        assert not L.errors, L.errors
        b.close()
    print('Explain this + Events: console hover ? → card (severity, meaning, next commands), Alt+E, Events view (engine events, severity filter, click → map ring, Explain): passed')

if __name__ == '__main__':
    main()
