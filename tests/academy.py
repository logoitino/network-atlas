"""v43 Troubleshooting Academy placement (browser): Learn ▸ Troubleshooting Academy opens it docked on the right; a ticket
loads its broken board with timer + coach, live hints that would give it away are hidden, typed commands are counted,
Show <device> rings the device, and the learning path card shows XP / level / streak / badges with Journal & drills."""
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
        L.menu('Learn', 'Troubleshooting Academy — tickets, coach, review…'); pg.wait_for_timeout(700)
        host = pg.locator('.learn-host-wrap.academy-host'); expect(host).to_be_visible()
        hb = host.bounding_box(); assert hb['width'] <= 410 and hb['x'] > 900, ('docked on the right like the guide', hb)
        expect(host.get_by_role('region', name='Troubleshooting Academy')).to_contain_text('XP')
        host.get_by_role('button', name=re.compile('My PC says no network')).click(); pg.wait_for_timeout(1500)
        expect(host).to_contain_text(re.compile(r'\d+:\d\d')); expect(host).to_contain_text('0 commands')
        expect(pg.locator('section.live-guide')).to_have_count(0)
        ch = host.locator('.acad-choice').first
        assert pg.evaluate("e=>getComputedStyle(e).color", ch.element_handle()) != pg.evaluate("e=>getComputedStyle(e).backgroundColor", ch.element_handle())
        pg.screenshot(path=str(ART / 'atlas-v43-academy-ticket.png'))
        host.get_by_role('button', name='Show PC-2').click(); pg.wait_for_timeout(700); expect(pg.locator('.hl-ring')).to_have_count(1)
        # a command typed in the switch console counts
        sw = next(d for d in L.board()['devices'] if d['name'] == 'ACC-2')
        host.get_by_role('button', name='Show ACC-2').click(); pg.wait_for_timeout(900); pg.keyboard.press('Escape')
        db = pg.locator(f'[data-device="{sw["id"]}"]').first.bounding_box(); pg.mouse.click(db['x'] + db['width'] * .3, db['y'] + db['height'] / 2, button='right'); pg.wait_for_timeout(300)
        pg.locator('.context-menu').get_by_role('menuitem', name='Open CLI').click(); pg.wait_for_timeout(800)
        inp = pg.get_by_placeholder(re.compile('Type a command')); inp.fill('show interfaces status'); inp.press('Enter'); pg.wait_for_timeout(600)
        expect(host).to_contain_text(re.compile('[1-9] commands?'))
        host.get_by_role('button', name='Close').first.click(); pg.wait_for_timeout(400)
        # learning path card: XP / level / streak / badges + Journal & drills
        L.menu('Learn', 'Learning path (Day one → Expert)…'); pg.wait_for_timeout(600)
        strip = pg.get_by_role('region', name='Troubleshooting Academy progress'); expect(strip).to_be_visible()
        expect(strip).to_contain_text('XP'); expect(strip).to_contain_text('streak')
        strip.get_by_role('button', name=re.compile('^Journal')).click(); pg.wait_for_timeout(500)
        expect(pg.locator('.learn-host-wrap.academy-host')).to_be_visible()
        assert not L.errors, L.errors
        b.close()
    print('Academy placement: Learn menu → docked right, ticket board + timer + coach, hints hidden, Show rings, commands counted, path card XP/streak + Journal & drills: passed')

if __name__ == '__main__':
    main()
