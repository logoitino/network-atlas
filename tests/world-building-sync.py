"""World <-> Network Builder live building sync:
1. Every building created in World (even with 0 devices) appears as a labelled outline in Network Builder.
2. Unassigned devices in Network Builder stay hidden in World (2D & 3D) by default until "Show unassigned" is checked.
3. Assigning a device to a building in Network Builder (drag into outline or right-click Building menu) immediately shows it in World.
Run from Terminal.app: scripts/run-browser-suite.sh world-building-sync world-sites
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page = ctx.new_page()
    lab = Lab(page, 'world')
    expect(page.locator('.world-view')).to_be_visible()

    # 1. Create an empty building in 2D World
    page.get_by_label('Add a site', exact=True).select_option('home')
    page.wait_for_timeout(350)
    b0 = lab.board()
    assert len(b0.get('sites', [])) == 1, b0.get('sites')
    site = b0['sites'][0]

    # 2. Switch to Network Builder -> the empty building outline is immediately visible on the 2D canvas
    page.evaluate("() => { location.hash = '#network'; }")
    page.wait_for_selector('svg.builder-diagram', timeout=10000)
    page.wait_for_timeout(400)
    if not page.locator('[data-site-frame]').count() and page.get_by_label('Workspace view', exact=True).count():
        lab.view('2d')
        page.wait_for_timeout(400)
    empty_frame = page.locator(f'[data-site-frame="{site["id"]}"]')
    expect(empty_frame).to_have_count(1)
    assert empty_frame.get_attribute('data-site-empty') == '1'
    assert empty_frame.get_attribute('data-site-name') == site['name']

    # 3. Add a device in Network Builder (unassigned) -> hidden in World 2D & 3D by default
    page.locator('.device-tray .dtray-tile').first.click()
    page.wait_for_timeout(400)
    b1 = lab.board()
    assert len(b1['devices']) == 1 and not b1['devices'][0].get('site'), b1['devices']

    page.evaluate("() => { location.hash = '#world'; }")
    expect(page.locator('.world-view')).to_be_visible(timeout=8000)
    page.wait_for_timeout(350)
    assert page.locator('.wv-outside-pad').count() == 0, 'unassigned hidden in 2D World by default'
    # Check "Show unassigned" -> appears in 2D World (in-view!) and 3D City
    cb = page.locator('.wv-unassigned-toggle input[type="checkbox"]')
    cb.check()
    expect(page.locator('.wv-outside-pad')).to_be_visible()
    page.get_by_role('button', name='3D city', exact=True).click()
    expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
    page.wait_for_timeout(900)
    expect(page.locator('.w3d-outside')).to_be_visible()
    # Uncheck -> hidden again in 3D City
    page.locator('.wv-unassigned-toggle input[type="checkbox"]').uncheck()
    page.wait_for_timeout(400)
    assert page.locator('.w3d-outside').count() == 0

    # 4. Back to Network Builder -> right-click device chassis -> Building -> assign to site
    page.evaluate("() => { location.hash = '#network'; }")
    page.wait_for_selector('svg.builder-diagram', timeout=10000)
    page.wait_for_timeout(400)
    dev_box = page.locator('svg.builder-diagram [data-device] > [role="button"]').first.bounding_box()
    assert dev_box, 'device button bounding box'
    page.mouse.click(dev_box['x'] + 10, dev_box['y'] + dev_box['height'] * 0.82, button='right')
    cm = page.locator('.context-menu')
    expect(cm).to_be_visible()
    # If right-click landed on a port instead of chassis bezel, enter its Device submenu
    dev_sub = cm.get_by_role('menuitem', name='Device:', exact=False)
    if dev_sub.count():
        dev_sub.first.click()
    bldg = cm.get_by_role('menuitem', name='Building', exact=True)
    expect(bldg).to_be_visible()
    bldg.click()
    cm.get_by_role('menuitem', name=site['name'], exact=True).click()
    page.wait_for_timeout(500)
    b2 = lab.board()
    assert b2['devices'][0].get('site') == site['id'], b2['devices'][0]
    assert page.locator(f'[data-site-frame="{site["id"]}"]').get_attribute('data-site-empty') is None

    # 5. Back to World (Show unassigned still OFF) -> building shows 1 assigned device immediately
    page.evaluate("() => { location.hash = '#world'; }")
    expect(page.locator('.world-view')).to_be_visible(timeout=8000)
    expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
    page.wait_for_timeout(900)
    plate = page.locator('.w3d-label').filter(has_text=site['name']).first
    assert plate.get_attribute('aria-label') == f'{site["name"]} · 1 device', plate.get_attribute('aria-label')
    assert page.locator('.w3d-outside').count() == 0
    assert not lab.errors, lab.errors
    ctx.close()
    browser.close()
print('world-building-sync: ok')
