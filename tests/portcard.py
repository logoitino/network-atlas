"""v40 port card (browser): hovering a port shows the pro-grade port card on every surface — 2D map, Data Center rack
elevation, 3D bench and the Diagram view's port pills — placed beside the port, never over it; keyboard focus on a port
shows it too; P pins it (pinned card with actions), Esc closes the pinned card; Shut / No shut actions change the port."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')

def clear_of(pg, r):
    """The (first) port card is visible and does not overlap rect r = [x0, y0, x1, y1]."""
    c = pg.locator('.port-card-wrap .port-card, .port-card.pc-tip').first.bounding_box()
    assert c, 'port card shown'
    assert c['x'] + c['width'] <= r[0] or r[2] <= c['x'] or c['y'] + c['height'] <= r[1] or r[3] <= c['y'], ('card covers the port', c, r)

def bb(loc):
    b = loc.bounding_box(); return [b['x'], b['y'], b['x'] + b['width'], b['y'] + b['height']]

def diagram_zoom(pg, notches=4):
    """Port names, trunk VLANs and host details appear in the Diagram once it is zoomed in (the panel says so)."""
    box = pg.locator('.dg-host').bounding_box(); pg.mouse.move(box['x'] + box['width'] * .5, box['y'] + box['height'] * .45)
    for _ in range(notches):
        if pg.locator('svg.diagram-svg [data-pill]').count(): break
        pg.mouse.wheel(0, -120); pg.wait_for_timeout(500)
    expect(pg.locator('svg.diagram-svg [data-pill]').first).to_be_attached()

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Campus core / access'); pg.wait_for_timeout(900)
        # 2D map: hover
        port = pg.locator('[data-port]').nth(3); r = bb(port); port.hover(); pg.wait_for_timeout(450); clear_of(pg, r)
        pg.mouse.move(700, 880); pg.wait_for_timeout(300); expect(pg.locator('.port-card-wrap')).to_have_count(0)
        # 2D map: keyboard focus on a port shows the card
        port.focus(); pg.wait_for_timeout(300); clear_of(pg, bb(port))
        # P pins the hovered port: a pinned card with actions; Shut / No shut change it; Esc closes the pinned card
        pid = port.get_attribute('data-port'); dev_id, pname = pid.split(':', 1)
        port.hover(); pg.wait_for_timeout(400); pg.keyboard.press('p'); pg.wait_for_timeout(300)
        pin = pg.locator('.pc-pins .port-card'); expect(pin).to_have_count(1)
        expect(pin.locator('.pc-why')).to_have_count(1)  # v40: learn's Why? chips live in the pinned card header
        pin.get_by_role('button', name='Shut', exact=True).click(); pg.wait_for_timeout(300)
        d = next(x for x in L.board()['devices'] if x['id'] == dev_id); assert pname in d['disabled'], d['disabled']
        expect(L.status).to_contain_text('disabled'); expect(L.status).to_contain_text('shutdown')  # vendor-worded (portAdminPhrase): "… disabled (shutdown)"
        pin.get_by_role('button', name='No shut', exact=True).click(); pg.wait_for_timeout(300)
        d = next(x for x in L.board()['devices'] if x['id'] == dev_id); assert pname not in d['disabled']
        pin.focus(); pg.keyboard.press('Escape'); pg.wait_for_timeout(250); expect(pg.locator('.pc-pins .port-card')).to_have_count(0)
        # Data Center rack elevation faceplates
        pg.goto(pg.url.split('#')[0] + '#datacenter'); pg.wait_for_timeout(1500)
        dp = pg.locator('[data-port]').nth(5); r = bb(dp); dp.hover(); pg.wait_for_timeout(450); clear_of(pg, r)
        # Data Center 3D racks
        L.view('3d'); pg.wait_for_timeout(2500)
        ps = pg.evaluate("(window.__atlas3dPorts?.()||[]).filter(p=>p.visible&&p.scene==='rack')")
        if ps:
            q = ps[len(ps) // 2]; pg.mouse.move(q['x'], q['y']); pg.wait_for_timeout(500); clear_of(pg, [q['x'] - 3, q['y'] - 3, q['x'] + 3, q['y'] + 3])
        rack3d = len(ps)
        # DC hall 3D: the selected cabinet opens its front door and shows its devices; hovering a socket shows the card
        L.view('floor'); pg.wait_for_timeout(1200)
        if pg.get_by_role('button', name='Adopt the racks on this board').count():
            pg.get_by_role('button', name='Adopt the racks on this board').click(); pg.wait_for_timeout(1200)
        pg.locator('.dc-seg.dc-dim button', has_text='3D').first.click(); pg.wait_for_timeout(3500)
        rid = next(d['rack'] for d in L.board()['devices'] if d.get('rack') and d['kind'] in ('switch', 'router'))
        pg.evaluate("id=>document.querySelector('.dc3-host').__dc3d.selectRack(id)", rid); pg.wait_for_timeout(2500)
        assert pg.evaluate("document.querySelector('.dc3-host').__dc3d.detailRack()") == rid, 'selected cabinet is detailed'
        pg.keyboard.press('Escape'); pg.mouse.move(5, 520); pg.wait_for_timeout(200)
        hp = pg.evaluate("(window.__atlasHallPorts?.()||[]).filter(p=>p.visible)"); assert hp, 'visible sockets in the DC hall'
        q = hp[len(hp) // 2]; pg.mouse.move(q['x'] - 20, q['y']); pg.wait_for_timeout(150); pg.mouse.move(q['x'], q['y']); pg.wait_for_timeout(600); clear_of(pg, [q['x'] - 3, q['y'] - 3, q['x'] + 3, q['y'] + 3])
        pg.mouse.down(); pg.wait_for_timeout(150); expect(pg.locator('.port3d-layer')).to_have_count(0); pg.mouse.up(); pg.wait_for_timeout(200)
        hall3d = len(hp)
        # walk mode: standing in front of a built cabinet (≤ 2.2 m, facing it) opens it; its sockets hover; walking clears the card
        pg.get_by_role('button', name='Walk', exact=True).click(); pg.wait_for_timeout(2000)
        assert pg.evaluate("id=>document.querySelector('.dc3-host').__dc3d.standBefore(id,1.1)", rid); pg.wait_for_timeout(1200)
        assert pg.evaluate("document.querySelector('.dc3-host').__dc3d.detailRack()") == rid, 'cabinet in front is detailed in walk mode'
        wp = pg.evaluate("(window.__atlasHallPorts?.()||[]).filter(p=>p.visible)"); assert wp, 'visible sockets while walking'
        q = wp[len(wp) // 2]; pg.mouse.move(q['x'] - 20, q['y']); pg.wait_for_timeout(150); pg.mouse.move(q['x'], q['y']); pg.wait_for_timeout(600); clear_of(pg, [q['x'] - 3, q['y'] - 3, q['x'] + 3, q['y'] + 3])
        pg.locator('.dc3-host canvas').focus(); pg.keyboard.down('s'); pg.wait_for_timeout(400); pg.keyboard.up('s'); pg.wait_for_timeout(300); expect(pg.locator('.port3d-layer')).to_have_count(0)
        pg.get_by_role('button', name='Orbit', exact=True).click(); pg.wait_for_timeout(800)
        hall_walk = len(wp)
        # 3D bench: hovering a socket shows the card beside its projected rect
        pg.goto(pg.url.split('#')[0] + '#network'); pg.wait_for_timeout(1200); L.view('3d'); pg.wait_for_timeout(2500)
        ps = pg.evaluate("(window.__atlas3dPorts?.()||[]).filter(p=>p.visible&&p.scene==='network')"); assert ps, 'visible 3D sockets'
        q = ps[len(ps) // 2]; pg.mouse.move(q['x'], q['y']); pg.wait_for_timeout(500); clear_of(pg, [q['x'] - 3, q['y'] - 3, q['x'] + 3, q['y'] + 3])
        pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(200)
        # Diagram view: port pills (hover, keyboard focus, Esc, Enter opens the port)
        L.view('diagram'); pg.wait_for_timeout(1200)
        diagram_zoom(pg)
        # a pill the pointer can reach: not off the drawing or under a panel
        n = pg.evaluate("[...document.querySelectorAll('svg.diagram-svg [data-pill][role=button]')].findIndex(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h&&e.contains(h)})"); assert n >= 0, 'a port name in reach'
        pill = pg.locator('svg.diagram-svg [data-pill][role=button]').nth(n); r = bb(pill); pill.hover(); pg.wait_for_timeout(400); clear_of(pg, r)
        pg.mouse.move(5, 520); pg.wait_for_timeout(300); expect(pg.locator('.dg-tip-layer')).to_have_count(0)
        pill.focus(); pg.wait_for_timeout(300); clear_of(pg, bb(pill))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200); expect(pg.locator('.dg-tip-layer')).to_have_count(0)
        pill.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
        assert pg.locator('.dock-inspector, [aria-label="Port settings"], .builder-dock').count() > 0
        assert not L.errors, L.errors
        b.close()
    print(f'Port card ({rack3d} rack / {hall3d} DC-hall / {hall_walk} walk sockets visible): 2D hover/focus, pin + Shut/No shut + Esc, DC rack elevation + 3D racks + DC hall 3D (orbit + walk), 3D bench, Diagram pills hover/focus/Esc/Enter — never over the port: passed')

if __name__ == '__main__':
    main()
