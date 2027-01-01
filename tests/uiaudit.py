"""v39 Part B UI audit (browser): the menu bar is keyboard-operable (WAI-ARIA menubar), Settings is a real modal (initial
focus, Esc, aria-modal, focus returns, menus work afterwards), the shortcuts sheet is context-aware, the career panel
stops above the device tray, the type scale stays on its 6 steps on the inspector screen, and at 390 px the tray search
no longer covers the category chips."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))
ACT = "document.activeElement.textContent.trim()"

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        bar = pg.get_by_role('menubar', name='Builder menu')
        # roving tabindex: one top item is tabbable
        assert pg.evaluate("document.querySelectorAll('[role=menubar] > .menu-top > [role=menuitem][tabindex=\"0\"]').length") == 1
        bar.get_by_role('menuitem', name='File', exact=True).focus()
        pg.keyboard.press('ArrowRight'); assert pg.evaluate(ACT) == 'Edit'
        pg.keyboard.press('ArrowLeft'); assert pg.evaluate(ACT) == 'File'
        pg.keyboard.press('End'); assert pg.evaluate(ACT) == 'Help'
        pg.keyboard.press('Home'); assert pg.evaluate(ACT) == 'File'
        pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(150)
        assert bar.get_by_role('menuitem', name='File', exact=True).get_attribute('aria-expanded') == 'true'
        assert pg.evaluate(ACT).startswith('New workspace'), pg.evaluate(ACT)
        pg.keyboard.press('ArrowUp'); pg.keyboard.press('ArrowDown'); assert pg.evaluate(ACT).startswith('New workspace')
        pg.keyboard.press('i'); assert pg.evaluate(ACT).startswith('Import from'), pg.evaluate(ACT)   # type-ahead
        pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(150); assert pg.locator('.menu-list.sub').count() == 1
        pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(150); assert pg.locator('.menu-list.sub').count() == 0 and pg.evaluate(ACT).startswith('Import from')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150); assert pg.locator('.menu-list').count() == 0 and pg.evaluate(ACT) == 'File'
        # typing a letter on the menu bar does not fire the app's single-letter shortcuts (L = Assistant)
        pg.keyboard.press('l'); pg.wait_for_timeout(200); assert pg.evaluate(ACT) == 'Labs'
        expect(pg.get_by_role('region', name='Assistant')).to_have_count(0)
        # Enter opens the focused menu; Enter on an item runs it
        bar.get_by_role('menuitem', name='File', exact=True).focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
        for _ in range(12):
            if pg.evaluate(ACT).startswith('Settings'): break
            pg.keyboard.press('ArrowDown')
        pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        dlg = pg.get_by_role('dialog', name='Settings'); expect(dlg).to_be_visible(); assert dlg.get_attribute('aria-modal') == 'true'
        assert pg.evaluate("!!document.activeElement.closest('[role=dialog]')"), 'focus moves into Settings'
        pad = pg.evaluate("(()=>{const h=document.querySelector('.settings-dlg .dlg-head').getBoundingClientRect(),d=document.querySelector('.settings-dlg').getBoundingClientRect();return h.left-d.left+0})()")
        assert pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.settings-dlg .dlg-head')).paddingLeft)") >= 12
        for _ in range(4): pg.keyboard.press('Tab')
        assert pg.evaluate("!!document.activeElement.closest('[role=dialog]')"), 'Tab stays in the dialog'
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250); expect(dlg).to_have_count(0)
        assert pg.evaluate("!!document.activeElement.closest('[role=menubar]')"), 'focus returns to the menu bar'
        bar.get_by_role('menuitem', name='View', exact=True).click(timeout=3000); expect(pg.locator('.menu-list')).to_have_count(1); pg.keyboard.press('Escape')
        # context-aware shortcuts sheet
        pg.locator('body').click(position={'x': 700, 'y': 400}); pg.keyboard.press('?'); pg.wait_for_timeout(250)
        sh = pg.get_by_role('dialog', name='Keyboard shortcuts'); expect(sh).to_contain_text('You are in: 2D map'); expect(sh).to_contain_text('3D views'); pg.keyboard.press('Escape')
        # type scale on the inspector screen
        L.load('Campus core / access'); pg.wait_for_timeout(700); L.select_device('core-1'); pg.wait_for_timeout(400)
        sizes = pg.evaluate("""(()=>{const m=new Set();for(const e of document.querySelectorAll('main.builder *')){if(e.closest('svg,canvas'))continue;if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;const r=e.getBoundingClientRect();if(!r.width||r.bottom<0||r.top>innerHeight)continue;m.add(getComputedStyle(e).fontSize);}return [...m]})()""")
        assert len(sizes) <= 6 and set(sizes) <= {'11px', '12px', '13px', '15px', '18px', '22px'}, sizes
        # career panel stops above the bottom-docked tray
        pg.goto(pg.url.split('#')[0] + '#career'); pg.wait_for_timeout(1200)
        # v56: on a wide desktop the tray docks left, so the career panel must simply never cover it (bottom tray: stop above it)
        c, t = pg.evaluate("['.career-host','.device-tray'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom}})")
        assert c['r'] <= t['l'] + 1 or c['l'] >= t['r'] - 1 or c['b'] <= t['t'] + 1 or c['t'] >= t['b'] - 1, (c, t)
        # 390 px: the tray search sits below the category chips
        p2 = b.new_page(viewport={'width': 390, 'height': 844}); L2 = Lab(p2); p2.wait_for_timeout(600)
        hits = p2.evaluate("""(()=>{const s=document.querySelector('.tray-search')?.getBoundingClientRect();return [...document.querySelectorAll('.tray-cats button')].map(b=>b.getBoundingClientRect()).filter(c=>s&&c.left<s.right&&s.left<c.right&&c.top<s.bottom&&s.top<c.bottom).length})()""")
        assert hits == 0, hits
        expect(p2.get_by_role('button', name='Load a starter lab')).to_be_visible()
        assert not L.errors and not L2.errors, (L.errors, L2.errors)
        # v44: one UI system + transitions (tests/_consistency.py)
        import _consistency; _consistency.run(b, Lab, ART)
        b.close()
    print('UI audit Part B: menubar keyboard, Settings modal, shortcuts sheet, type scale, career vs tray, 390 tray; v44 consistency (buttons, close, disabled, focus ring, panel titles, breadcrumb, view transitions, context kept, no chrome jumps, undo, reduced motion): passed')

if __name__ == '__main__':
    main()
