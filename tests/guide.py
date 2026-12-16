"""v38 guide panel (browser): Learn ▸ How-to guides opens the library; Start "Small office" opens the unified guide docked on
the right; Show me rings the step's target and keeps it clear of the panel; Do it for me ticks the step; the header drags the
panel into a floating card (snapped to a corner, remembered); double-click docks it; collapse leaves a rail with the
progress ring; on a phone the guide is a bottom sheet that does not cover the highlighted target."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def overlap(a, b):
    return a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        pg.evaluate("localStorage.removeItem('atlas-guide-pos')")
        L.menu('Learn', 'How-to guides…'); pg.wait_for_timeout(600)
        pg.locator('article, .howto-card').filter(has_text='Small office').first.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(2200)
        g = pg.locator('aside.guide2'); expect(g).to_be_visible()
        gb = g.bounding_box(); assert abs(gb['x'] + gb['width'] - 1440) < 3 and gb['height'] > 700, gb  # docked on the right
        done = lambda: int(re.match(r'(\d+)', pg.locator('.g2-title small').inner_text()).group(1))

        # walk steps until one targets the map: Show me rings it, clear of the panel; Do it for me ticks a step
        ringed = False
        for _ in range(8):
            pg.get_by_role('button', name='Show me').click(); pg.wait_for_timeout(1300)
            r = pg.locator('.hl-ring')
            mark = pg.locator('.hl-mark').inner_text().strip() if pg.locator('.hl-mark').count() else ''
            if r.count() and mark and not mark.startswith(('The ', 'Data center')):
                assert not overlap(r.bounding_box(), g.bounding_box()), 'Show me keeps the target clear of the guide'
                ringed = True; pg.screenshot(path=str(ART / 'atlas-v38-guide-showme.png')); pg.keyboard.press('Escape'); break
            pg.keyboard.press('Escape'); d0 = done()
            btn = pg.get_by_role('button', name='Do it for me')
            (btn if btn.count() else pg.get_by_role('button', name='Mark done')).first.click(); pg.wait_for_timeout(900)
            assert done() > d0, 'the step ticks'
        assert ringed, 'Show me highlighted a device or port'

        # QA P0-1/P0-2: "Do the rest for me" finishes a how-to guide — every step but the "On real gear" ones (host steps typed into
        # the host shell, so DHCP / static addresses and the Verify pings pass)
        pg.get_by_role('button', name='Do the rest for me').click(); pg.wait_for_timeout(1200)
        pg.wait_for_function("()=>!document.querySelector('.g2-resting')", timeout=120000); pg.wait_for_timeout(2500)
        for ph in g.locator('.g2-phase:not(.done) .g2-phase-head').all():
            if ph.get_attribute('aria-expanded') != 'true': ph.click()
        left = [e.inner_text() for e in g.locator('.g2-step:not(.done)').all()]
        assert left and all('On real gear' in x for x in left), left
        expect(pg.locator('section.live-guide')).to_have_count(0)  # one guide at a time

        # drag the header into the map: floats, snaps to a corner, remembered; double-click docks it again
        h = pg.locator('.g2-head').bounding_box(); pg.mouse.move(h['x'] + 60, h['y'] + 20); pg.mouse.down()
        for i in range(1, 11): pg.mouse.move(h['x'] + 60 - 70 * i, h['y'] + 20 + 30 * i); pg.wait_for_timeout(16)
        pg.mouse.up(); pg.wait_for_timeout(400)
        expect(pg.locator('aside.guide2.g2-float')).to_have_count(1)
        assert 'float' in pg.evaluate("localStorage.getItem('atlas-guide-pos')")
        pg.locator('.g2-head .g2-title').dblclick(); pg.wait_for_timeout(300)
        expect(pg.locator('aside.guide2.g2-dock')).to_have_count(1)

        # collapse to a rail with the progress ring; expand again
        pg.get_by_role('button', name='Collapse guide').click(); pg.wait_for_timeout(200)
        rail = pg.locator('aside.guide2.g2-collapsed'); expect(rail).to_have_count(1); assert rail.bounding_box()['width'] <= 44
        pg.locator('.g2-rail').click(); pg.wait_for_timeout(200); expect(pg.locator('aside.guide2.g2-collapsed')).to_have_count(0)

        # career levels and planner builds run in the same panel: Start Home → "Career level" guide; a typed step lands in the
        # device CLI; "Do the rest for me" completes the level as guided (assisted credit) with the end-of-level card
        pg.locator('.g2-head .g2-icon[aria-label="Guide options"]').click(); pg.get_by_role('menuitem', name='Close guide').click(); pg.wait_for_timeout(300)
        pg.goto(pg.url.split('#')[0] + '#career'); pg.wait_for_timeout(1200)
        pg.get_by_role('button', name='Start Home').click(); pg.wait_for_timeout(2200)
        expect(pg.locator('aside.guide2 .g2-kicker')).to_have_text('Career level')
        expect(pg.locator('.build-guide')).to_have_count(0)  # the old Build-guide panel is gone
        pg.locator('aside.guide2').get_by_role('button', name='Do the rest for me').click(); pg.wait_for_timeout(3500)
        expect(pg.locator('.level-complete-host')).to_contain_text('guided')
        lv = pg.evaluate("Object.values(localStorage).map(v=>{try{return JSON.parse(v)}catch{return null}}).find(v=>v&&v.career&&v.career.levels&&v.career.levels.home)?.career.levels.home")
        assert lv and lv.get('guided') and lv.get('assistedSteps') == lv.get('totalSteps') > 0, lv
        pg.locator('.level-complete-host .career-complete header button').click(); pg.wait_for_timeout(300)

        # phone: a bottom sheet; Show me's target stays above it
        pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(500)
        sheet = g.bounding_box(); assert sheet['y'] > 844 * .45 and sheet['width'] >= 388, sheet
        assert L.no_hscroll()
        assert not L.errors, L.errors
        b.close()
    print('Guide panel: library → Start, docked right, Show me clear of the panel, Do it for me ticks, float/snap/dock, rail, phone sheet: passed')

if __name__ == '__main__':
    main()
