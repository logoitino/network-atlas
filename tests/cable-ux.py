"""Chrome E2E proof for Connections cable UX perfection:
1. Connections tray cable tooltip is a concise 1-line summary (never an 18-line wall covering the tray).
2. Dragging a cable from Connections onto empty canvas puts it cleanly back (never stuck on mouse).
3. Clicking a cable in Connections arms it with the floating 'Put down (Esc)' bar, and clicking empty canvas puts it down cleanly.
4. Dragging a Cat6 cable directly onto a device body auto-plugs a free compatible port, and clicking the far device completes the link.
5. Clicking the cable on the map highlights it (.cable-halo + .cable-multi), opens the Manage/Delete bar (Inspect, Test, Explain, Delete),
   and pressing Delete removes it cleanly (with Ctrl+Z undo).
6. Delete tool (D) + clicking a cable removes it immediately.
Run from Terminal.app: scripts/run-browser-suite.sh cable-ux builder contextswitch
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
    lab = Lab(page)
    page.set_default_timeout(12000)

    # Start with a clean two-device board (no cables yet)
    lab.load('Sample: laptop + server')
    page.wait_for_timeout(500)
    b0 = lab.board()
    assert len(b0['cables']) >= 2

    # 1. Connections tray tooltip is concise (1 line, <= 160 chars)
    page.get_by_role('tab', name='Connections').click()
    cat6 = page.get_by_role('button', name='Cable Cat6 Ethernet', exact=True)
    expect(cat6).to_be_visible()
    tip = cat6.get_attribute('title') or ''
    assert '\n' not in tip and len(tip) <= 160, f'Tray cable tooltip too long: {tip!r}'

    # 2. Drag Cat6 onto empty canvas -> puts back cleanly (no stuck cable-ghost, no armed bar)
    tile = cat6.bounding_box()
    svg = page.locator('svg.builder-diagram').bounding_box()
    assert tile and svg
    page.mouse.move(tile['x'] + tile['width'] / 2, tile['y'] + tile['height'] / 2)
    page.mouse.down()
    page.mouse.move(svg['x'] + 40, svg['y'] + 40, steps=8)
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(page.locator('.cable-ghost')).to_have_count(0)
    expect(page.locator('.cable-armed-bar')).to_have_count(0)

    # 3. Click Cat6 -> armed bar appears -> click empty canvas (bottom-right, clear of top-left tool rail) puts it down cleanly
    cat6.click()
    expect(page.locator('.cable-armed-bar')).to_be_visible()
    page.mouse.click(svg['x'] + svg['width'] * 0.85, svg['y'] + svg['height'] * 0.85)
    page.wait_for_timeout(200)
    expect(page.locator('.cable-armed-bar')).to_have_count(0)

    # Helper: compute an exact real screen coordinate ON the SVG cable stroke (midpoint along path length)
    def cable_mid_screen(idx=0):
        return page.locator('g.direct-link path.cable-route').nth(idx).evaluate('''p => {
            const pt = p.getPointAtLength(p.getTotalLength() * 0.5).matrixTransform(p.getScreenCTM());
            return { x: pt.x, y: pt.y };
        }''')

    # 4. Click an existing cable on the 2D map -> highlights unmistakably + opens Manage/Delete bar -> Delete key removes it -> Ctrl+Z restores
    c_before = len(lab.board()['cables'])
    pt0 = cable_mid_screen(0)
    page.mouse.click(pt0['x'], pt0['y'])
    page.wait_for_timeout(200)
    expect(page.locator('g.direct-link path.cable-halo')).to_have_count(1)
    bar = page.get_by_role('toolbar', name='Manage selected cable')
    expect(bar).to_be_visible()
    expect(bar.get_by_role('button', name='Inspect', exact=True)).to_be_visible()
    expect(bar.get_by_role('button', name='Test', exact=True)).to_be_visible()
    expect(bar.get_by_role('button', name='Delete', exact=True)).to_be_visible()
    page.keyboard.press('Delete')
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_before - 1, 'Delete key must remove selected cable'

    # Undo restores the cable cleanly
    page.keyboard.press('Control+z')
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_before, 'Undo must restore deleted cable'

    # 5. Delete tool (D) + clicking a cable deletes it immediately, then drag Cat6 directly onto two device bodies to reconnect!
    page.get_by_role('navigation', name='Tools').get_by_role('button', name='Delete', exact=True).click()
    pt1 = cable_mid_screen(0)
    page.mouse.click(pt1['x'], pt1['y'])
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_before - 1, 'Delete tool click must remove cable'
    page.get_by_role('navigation', name='Tools').get_by_role('button', name='Select / move', exact=True).click()
    # Drag Cat6 onto the disconnected device body -> auto-plugs free compatible port -> click switch body completes link
    b_now = lab.board()
    used = {(e['device'], e['port']) for c in b_now['cables'] for e in (c['a'], c['b'])}
    sw_dev = next(d for d in b_now['devices'] if d['kind'] == 'switch')
    free_host = next(d for d in b_now['devices'] if d['id'] != sw_dev['id'] and not any(u[0] == d['id'] for u in used))
    host_box = page.locator(f'g[data-device="{free_host["id"]}"]').bounding_box()
    sw_box = page.locator(f'g[data-device="{sw_dev["id"]}"]').bounding_box()
    tile2 = cat6.bounding_box()
    assert host_box and sw_box and tile2
    page.mouse.move(tile2['x'] + tile2['width'] / 2, tile2['y'] + tile2['height'] / 2)
    page.mouse.down()
    page.mouse.move(host_box['x'] + host_box['width'] / 2, host_box['y'] + host_box['height'] / 2, steps=8)
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(page.locator('.cable-armed-bar')).to_be_visible()
    page.mouse.click(sw_box['x'] + sw_box['width'] / 2, sw_box['y'] + sw_box['height'] / 2)
    page.wait_for_timeout(250)
    # v57 (Packet Tracer parity): a click on the device body lists its ports with the best free one first; a click on a port connects at once
    chooser = page.locator('.port-chooser')
    if chooser.count():
        expect(chooser.locator('.pc-best')).to_be_focused(); page.keyboard.press('Enter'); page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_before, 'Dragging onto device body + clicking far device must complete link'
    expect(page.locator('.cable-armed-bar')).to_have_count(0)

    # 6. Logical Diagram view -> click a cable link -> highlights & opens Manage selected cable bar -> Delete & Ctrl+Z undo
    lab.view('diagram')
    page.wait_for_selector('svg.diagram-svg [data-cable-id]', state='attached', timeout=8000)
    page.wait_for_timeout(300)
    dg_pt = page.locator('svg.diagram-svg [data-cable-id] line').first.evaluate('''ln => {
        const x = (ln.x1.baseVal.value + ln.x2.baseVal.value) * 0.5;
        const y = (ln.y1.baseVal.value + ln.y2.baseVal.value) * 0.5;
        const svg = ln.ownerSVGElement, p = svg.createSVGPoint();
        p.x = x; p.y = y;
        const q = p.matrixTransform(ln.getScreenCTM());
        return { x: q.x, y: q.y };
    }''')
    page.mouse.click(dg_pt['x'], dg_pt['y'])
    page.wait_for_timeout(200)
    expect(page.locator('svg.diagram-svg [data-cable-id][aria-pressed="true"] line[stroke="#1677ff"]')).to_have_count(1)  # the wide halo, whatever its exact opacity
    expect(page.get_by_role('toolbar', name='Manage selected cable')).to_be_visible()
    page.keyboard.press('Delete')
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_before - 1, 'Delete key must remove selected cable in Logical Diagram'
    page.keyboard.press('Control+z')
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_before, 'Undo must restore cable in Logical Diagram'

    # 7. Return to 2D Builder -> select cable in tray -> visible cable follows pointer -> tight magnetic snap on port -> pull-out off port & pull existing plugged cable out of port
    lab.view('2d')
    page.wait_for_selector('svg.builder-diagram [data-port]', timeout=8000)
    page.wait_for_timeout(250)
    box = page.locator('svg.builder-diagram').bounding_box()
    assert box, 'Expected visible 2D builder SVG'
    cat6 = page.locator('.device-tray .dtray-cable').filter(has_text='Cat6').first
    cat6.click()
    page.wait_for_timeout(150)
    # Move onto open canvas -> free-hanging cable + connector head must be visible right away
    page.mouse.move(box['x'] + box['width'] * 0.5, box['y'] + box['height'] * 0.22)
    page.wait_for_timeout(150)
    expect(page.locator('.dnd-carry-free.cable-ghost')).to_be_visible()
    expect(page.locator('.carry-layer .dnd-mag-ring')).to_have_count(0)
    # Move directly over a free fitting RJ45 port on the switch -> tight magnetic snap engages
    free_port = page.locator('svg.builder-diagram [data-port]').evaluate_all('''els => {
        for (const el of els) {
            if (el.classList.contains('port-match')) {
                const r = el.querySelector('.port-ring')?.getBoundingClientRect() || el.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            }
        }
        return null;
    }''')
    assert free_port, 'Expected a compatible free port highlighted for Cat6'
    page.mouse.move(free_port['x'], free_port['y'])
    page.wait_for_timeout(150)
    expect(page.locator('.carry-layer .dnd-mag-ring')).to_have_count(1)
    expect(page.locator('.dnd-carry-free.is-snapped')).to_be_visible()
    # Pull cursor away past tight release hysteresis -> cleanly detaches (pulls out)
    page.mouse.move(free_port['x'], free_port['y'] - 48)
    page.wait_for_timeout(150)
    expect(page.locator('.carry-layer .dnd-mag-ring')).to_have_count(0)
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)

    # Pull an already-plugged cable straight out of its port by dragging off its occupied port onto empty canvas -> unplugs (Ctrl+Z restores)
    busy_port = page.locator('svg.builder-diagram [data-port]').evaluate_all('''els => {
        for (const el of els) {
            if (el.classList.contains('port-busy')) {
                const r = el.querySelector('.port-ring')?.getBoundingClientRect() || el.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            }
        }
        return null;
    }''')
    assert busy_port, 'Expected an occupied port (.port-busy) to test pull-out-of-port'
    c_now = len(lab.board()['cables'])
    page.mouse.move(busy_port['x'], busy_port['y'])
    page.mouse.down()
    page.mouse.move(box['x'] + box['width'] * 0.85, box['y'] + box['height'] * 0.85, steps=8)
    page.wait_for_timeout(150)
    expect(page.locator('.carry-layer .wire-rubber')).to_have_count(1)
    page.mouse.up()
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_now - 1, 'Pulling a plugged cable out onto empty canvas must unplug it'
    page.keyboard.press('Control+z')
    page.wait_for_timeout(250)
    assert len(lab.board()['cables']) == c_now, 'Ctrl+Z must restore pulled-out cable'

    assert not lab.errors, lab.errors
    ctx.close()
    browser.close()
print('cable-ux: ok')
