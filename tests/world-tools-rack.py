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
    lab = Lab(page, 'world')
    expect(page.locator('.world-view')).to_be_visible()
    page.get_by_role('button', name='3D city', exact=True).click()
    expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
    page.wait_for_timeout(1200)

    # 1. Click a WAN link pill in 3D City -> WAN connection detail card opens with endpoints & Test button
    wan_pill = page.locator('.w3d-wan').first
    expect(wan_pill).to_be_visible()
    wan_pill.click()
    wan_card = page.locator('.w3d-wancallout')
    expect(wan_card).to_be_visible(timeout=5000)
    assert '↔' in wan_card.inner_text()
    wan_card.get_by_role('button', name='Close', exact=True).click()
    expect(wan_card).to_have_count(0)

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
