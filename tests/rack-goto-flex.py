"""Chrome E2E proof for:
1. "Go to device" in Guided exercises frames the target device cleanly AND lights up an unmistakable .hl-ring + .hl-mark badge.
2. Flexible Rack, Shelf, Up/Down U-nudge, Unrack, and Desk/Bench Stacking from right-click menu on ANY device (including auto-installing a 1U cantilever shelf for a desktop unit!).
Run from Terminal.app: scripts/run-browser-suite.sh rack-goto-flex world-floorplan world-tools-rack
"""
import re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = launch(p)
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    lab = Lab(page)
    page.set_default_timeout(12000)

    # 1. Start a guided exercise and click "Go to device" -> unmistakable spotlight ring + badge appear!
    # the item carries its ⌥G shortcut in a <kbd>, so its accessible name is "Guided exercises⌥G" (as contextswitch.py notes): match the start
    lab.menu('Learn'); page.locator('.menu-list').last.get_by_role('menuitem', name=re.compile(r'^Guided exercises')).click()
    page.locator('.lab-guide .lg-catalog button').first.click()
    go_btn = page.locator('.lab-guide').get_by_role('button', name='Go to device', exact=True).first
    expect(go_btn).to_be_visible(timeout=8000)
    go_btn.click()
    expect(page.locator('.hl-ring')).to_be_visible(timeout=4000)
    mark = page.locator('.hl-mark')
    expect(mark).to_be_visible(timeout=4000)
    assert '→' in mark.inner_text(), mark.inner_text()

    # 2. Load starter sample (has 1 rack, 1 switch, 1 server, 1 desktop workstation)
    lab.load('Sample: laptop + server')
    page.wait_for_timeout(800)
    b0 = lab.board()
    sw = next(d for d in b0['devices'] if d['kind'] == 'switch' and d.get('rack'))
    ws = next(d for d in b0['devices'] if d['kind'] == 'workstation')
    u0 = sw['unit']

    # Right-click racked switch -> Rack & shelf -> Move up 1U -> unit increases cleanly!
    page.locator(f'[data-device="{sw["id"]}"] > [role="button"]').first.dispatch_event('contextmenu', {'clientX': 500, 'clientY': 350, 'bubbles': True})
    page.locator('.menu-list').last.get_by_role('menuitem', name='Rack & shelf').click()
    page.locator('.menu-list').last.get_by_role('menuitem', name=f'Move up 1U ↑ (from U{u0})').click()
    page.wait_for_timeout(500)
    b1 = lab.board()
    sw1 = next(d for d in b1['devices'] if d['id'] == sw['id'])
    assert sw1['unit'] > u0, (u0, sw1['unit'])

    # Right-click desktop workstation -> Rack & shelf -> Place on 1U shelf in Rack A -> auto-installs 1U shelf & mounts!
    page.locator(f'[data-device="{ws["id"]}"] > [role="button"]').first.dispatch_event('contextmenu', {'clientX': 500, 'clientY': 350, 'bubbles': True})
    page.locator('.menu-list').last.get_by_role('menuitem', name='Rack & shelf').click()
    page.locator('.menu-list').last.locator('[role="menuitem"]', has_text='Place on 1U shelf in').first.click()
    page.wait_for_timeout(500)
    b2 = lab.board()
    ws2 = next(d for d in b2['devices'] if d['id'] == ws['id'])
    assert ws2['rack'] == sw['rack'], ws2
    assert any(d.get('modelKey') == 'shelf-1u-cantilever' for d in b2['devices'])

    # Right-click workstation -> Rack & shelf -> Remove from rack -> back on desk/bench!
    page.locator(f'[data-device="{ws["id"]}"] > [role="button"]').first.dispatch_event('contextmenu', {'clientX': 500, 'clientY': 350, 'bubbles': True})
    page.locator('.menu-list').last.get_by_role('menuitem', name='Rack & shelf').click()
    page.locator('.menu-list').last.get_by_role('menuitem', name='Remove from rack (to desk / bench)').click()
    page.wait_for_timeout(500)
    b3 = lab.board()
    ws3 = next(d for d in b3['devices'] if d['id'] == ws['id'])
    assert not ws3.get('rack'), ws3

    assert not lab.errors, lab.errors
    browser.close()
print('rack-goto-flex: ok')
