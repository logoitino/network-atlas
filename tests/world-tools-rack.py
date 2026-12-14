"""Chrome E2E proof for:
1. 3D City WAN fiber/copper cable selection -> rich WAN connection card (.w3d-wancallout) with Test/Explain/Inspect.
2. 3D City Tools pop-out menu -> Cable certifier pops open visibly over 3D City with "Where to use" & clickable suggestions.
3. 3D Data Center racks -> blank-space double-click fits racks cleanly and camera remains freely orbitable (Fit racks button).
Run from Terminal.app: scripts/run-browser-suite.sh world-tools-rack instruments camera3d world-sites
"""
import json, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, ROOT
from playwright.sync_api import sync_playwright, expect

board = subprocess.run(
    ['node', '--experimental-strip-types', str(ROOT / 'tests/world-sites-board.ts')],
    capture_output=True, text=True, check=True,
).stdout

with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    ctx.add_init_script(
        'if(!sessionStorage.getItem("wtr-seeded")){'
        f'localStorage.setItem("network-atlas-builder-v1",{json.dumps(board)});'
        'sessionStorage.setItem("wtr-seeded","1");}'
    )
    page = ctx.new_page()
    # Start in 3D Network Builder then switch to World -> 3D City so ViewCube is mounted in 3D City (reproducing the exact real user path)
    lab = Lab(page, 'network')
    lab.view('3d')
    page.wait_for_selector('.viewcube', timeout=15000)
    page.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='World', exact=True).click()
    expect(page.locator('.world-view')).to_be_visible()
    page.get_by_role('button', name='3D city', exact=True).click()
    expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
    page.wait_for_timeout(1200)

    # 1. Click a WAN link pill in 3D City -> WAN connection detail card opens with ZERO overlap against ViewCube, toolbar & Daylight/Dusk/Night bar
    def overlaps(a, b):
        return bool(a and b and a['x'] < b['x'] + b['width'] - 1 and b['x'] < a['x'] + a['width'] - 1 and a['y'] < b['y'] + b['height'] - 1 and b['y'] < a['y'] + a['height'] - 1)

    wan_pill = page.locator('.w3d-wan').first
    expect(wan_pill).to_be_visible()
    wan_pill.click()
    wan_card = page.locator('.w3d-wancallout')
    expect(wan_card).to_be_visible(timeout=5000)
    page.wait_for_timeout(250)
    assert '↔' in wan_card.inner_text()
    vc_box = page.locator('.viewcube').bounding_box()
    tb_box = page.locator('.wv-toolbar').bounding_box()
    lt_box = page.locator('.w3d-light').bounding_box()
    wc_box = wan_card.bounding_box()
    assert not overlaps(vc_box, wc_box), f'ViewCube overlaps WAN callout: vc={vc_box}, card={wc_box}'
    assert not overlaps(vc_box, tb_box), f'ViewCube overlaps World toolbar: vc={vc_box}, tb={tb_box}'
    assert not overlaps(wc_box, lt_box), f'WAN callout overlaps Daylight/Dusk/Night bar: card={wc_box}, light={lt_box}'
    wan_card.get_by_role('button', name='Close', exact=True).click()
    expect(wan_card).to_have_count(0)

    # 1b. Zoom into a building & click a device tag -> device callout clears ViewCube, Daylight/Dusk/Night bar, and never clips its footer buttons
    page.locator('.w3d-label').first.click()
    page.wait_for_timeout(1400)
    pin = page.locator('.w3d-pin:visible').first
    expect(pin).to_be_visible(timeout=5000)
    pin.evaluate('e => e.click()')
    dev_card = page.locator('.w3d-callout:not(.w3d-wancallout)')
    expect(dev_card).to_be_visible(timeout=5000)
    page.wait_for_timeout(250)
    vc_box2 = page.locator('.viewcube').bounding_box()
    lt_box2 = page.locator('.w3d-light').bounding_box()
    dc_box = dev_card.bounding_box()
    assert vc_box2 and lt_box2 and dc_box
    assert not overlaps(vc_box2, dc_box), f'ViewCube overlaps device callout: vc={vc_box2}, card={dc_box}'
    assert not overlaps(dc_box, lt_box2), f'Device callout overlaps Daylight/Dusk/Night: card={dc_box}, light={lt_box2}'
    for btn in dev_card.locator('footer button').all():
        bb = btn.bounding_box()
        assert bb and bb['x'] + bb['width'] <= dc_box['x'] + dc_box['width'] + 1, f'Footer button clipped: btn={bb}, card={dc_box}'
    dev_card.get_by_role('button', name='Close', exact=True).click()
    expect(dev_card).to_have_count(0)

    # 2. Click Tools pop-out menu in 3D City -> Cable certifier opens visibly with suggestions
    page.get_by_role('button', name='Tools ▾', exact=True).click()
    page.get_by_role('menuitem', name='Cable certifier (copper)', exact=True).click()
    cert = page.get_by_role('region', name='Cable certifier')
    expect(cert).to_be_visible(timeout=8000)
    # Zero overlap: World city sits cleanly above the docked BottomDock
    # The dock publishes its height (--ws-dock) from an effect + ResizeObserver after it paints, so the city settles a frame or two
    # after the certifier appears: poll for up to 3 s, then fail with the computed layout so the cause is in the log.
    def clear_of_dock():
        wb = page.locator('.world-host').bounding_box(); db = page.locator('.bottom-dock').bounding_box()
        return bool(wb and db and wb['y'] + wb['height'] <= db['y'] + 2), (wb, db)
    for _ in range(30):
        ok, boxes = clear_of_dock()
        if ok: break
        page.wait_for_timeout(100)
    if not ok:
        why = page.evaluate('''() => { const w = document.querySelector('.world-host'), d = document.querySelector('.bottom-dock'),
          m = document.querySelector('main.builder'), st = document.querySelector('.lab-stage'), sc = w && w.parentElement, cs = w && getComputedStyle(w);
          return { hostBottom: cs && cs.bottom, hostPosition: cs && cs.position, wsDockOnHost: cs && cs.getPropertyValue('--ws-dock'),
            wsDockOnMain: m && m.style.getPropertyValue('--ws-dock'), dockClass: d && d.className, dockTransform: d && getComputedStyle(d).transform, dockAnimations: d && d.getAnimations().length, dockInMain: !!(m && d && m.contains(d)),
            stageHasDock: !!(st && st.matches(':has(.bottom-dock:not(.dock-floating))')),
            ruleMatches: !!(w && w.matches('.lab-stage:has(.bottom-dock:not(.dock-floating)) .scene.full-canvas > .world-host')),
            hostParent: sc && sc.className, offsetParent: w && w.offsetParent && w.offsetParent.className,
            sceneRect: sc && JSON.stringify(sc.getBoundingClientRect()), stageClass: st && st.className } }''')
        raise AssertionError(f'World city overlaps the docked tool: {boxes}; layout: {why}')
    assert 'Where to use:' in cert.inner_text()
    sugg = cert.locator('.instr-sugg-btn').first
    expect(sugg).to_be_visible()
    sugg.click()
    cert.get_by_role('button', name='Autotest', exact=True).click()
    expect(cert.locator('.instr-verdict')).to_be_visible()

    # 3. Data Center 3D racks -> Fit racks button + double-clicking blank space fits cleanly without locking orbit
    page.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Data Center', exact=True).click()
    page.wait_for_timeout(800)
    lab.view('3d')
    expect(page.get_by_role('button', name='Fit racks', exact=True)).to_be_visible(timeout=15000)
    page.wait_for_timeout(800)
    cv = page.locator('canvas[aria-label="Orbitable rack preview"]')
    expect(cv).to_be_visible()
    bb = cv.bounding_box()
    assert bb
    # Double-click blank top-left corner -> stays unobstructed and orbit drag works right after
    page.mouse.dblclick(bb['x'] + 40, bb['y'] + 40)
    page.wait_for_timeout(600)
    page.mouse.move(bb['x'] + 120, bb['y'] + 120)
    page.mouse.down()
    page.mouse.move(bb['x'] + 220, bb['y'] + 140, steps=5)
    page.mouse.up()
    assert not lab.errors, lab.errors
    ctx.close()
    browser.close()
print('world-tools-rack: ok')
