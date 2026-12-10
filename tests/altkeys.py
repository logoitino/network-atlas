"""v49 owner ask: bare letters never switch tools or open panels (typing in the CLI or anywhere else); Alt / Option + letter
does — Alt+N picks the note tool, Alt+V back to select; badges and tooltips show the Alt form."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    b = launch(p); pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(10000)
    L.load('Campus core / access'); pg.wait_for_timeout(700)
    tool = lambda: pg.evaluate("[...document.querySelectorAll('button[aria-pressed=true][aria-keyshortcuts^=\"Alt+\"]')].map(b=>b.getAttribute('aria-label')).join('|')")
    panels = lambda: pg.evaluate("document.querySelectorAll('.check-panel,.traffic-panel,.planner,.osi-panel,.guide-panel,.lab-guide,.shortcuts-help,[aria-label=\"Keyboard shortcuts\"]').length")
    t0, p0 = tool(), panels()
    assert 'Select' in t0, t0
    # bare letters on the canvas: nothing changes
    pg.mouse.click(700, 760); pg.wait_for_timeout(200)
    for k in 'vhidnpfgtlkocr':
        pg.keyboard.press(k); pg.wait_for_timeout(60)
    assert tool() == t0 and panels() == p0, (tool(), panels())
    # bare letters typed in the CLI: they reach the CLI, never the tool rail
    L.select_device('access-1'); pg.keyboard.press('Escape') if False else None
    pg.keyboard.press('Control+k'); pal = pg.get_by_role('dialog', name='Command palette'); pal.locator('input').fill('CLI · access-1'); pg.wait_for_timeout(500)
    pal.get_by_role('option').first.click(); pg.wait_for_timeout(900)
    inp = pg.get_by_placeholder(re.compile('Type a command')).last; inp.click()
    pg.keyboard.type('show vlan brief hidden ping'); pg.wait_for_timeout(200)
    assert inp.input_value().startswith('show vlan brief hidden ping'), inp.input_value()
    assert tool() == t0 and panels() == p0, ('typing switched a tool / opened a panel', tool(), panels())
    inp.fill(''); pg.mouse.click(700, 760); pg.wait_for_timeout(200)
    # Alt + letter does
    pg.keyboard.press('Alt+n'); pg.wait_for_timeout(200); assert 'note' in tool().lower(), tool()
    pg.keyboard.press('Alt+v'); pg.wait_for_timeout(200); assert 'Select' in tool(), tool()
    pg.keyboard.press('Alt+h'); pg.wait_for_timeout(200); assert 'Pan' in tool(), tool()
    pg.keyboard.press('Alt+v'); pg.wait_for_timeout(200)
    # badges / tooltips show the Alt form
    keys = pg.locator('kbd.rail-key').all_inner_texts(); assert keys and all(re.match(r'^(Alt\+|⌥)[A-Z]$', k) for k in keys), keys
    assert pg.locator('button[aria-keyshortcuts="Alt+V"]').first.get_attribute('title').endswith('(Alt+V)') or '⌥V' in pg.locator('button[aria-keyshortcuts="Alt+V"]').first.get_attribute('title')
    pg.keyboard.press('?'); pg.wait_for_timeout(300); sh = pg.locator('body').inner_text(); assert re.search(r'(Alt\+|⌥)V', sh), 'the shortcuts sheet shows Alt+V'
    assert not L.errors, L.errors
    b.close()
print('v49 Alt shortcuts: bare v/h/i/d/n/p/f/g/t/l/k/o/c/r on the canvas and in the CLI switch nothing; Alt+N / Alt+V / Alt+H switch tools; badges, tooltips and the shortcuts sheet show Alt+key: passed')
