"""v38 workspace layout (browser): the device tray, the tool rail and the configure window dock to an edge or float.
Drag a grip (snap zones show; drop on an edge docks, anywhere else floats), resize a docked border or a floating corner
(tray tiles reflow into more columns), double-click a grip to dock back, Maximize / Restore the configure window, move a
panel with the keyboard, layouts persist across reloads, View ▸ Workspace ▸ Reset layout restores the defaults, the map
refits around panels, and a phone keeps its bottom sheets."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def box(pg, sel):
    return pg.evaluate("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height,r:r.right,b:r.bottom}}", sel)

def drag(pg, sel, to, steps=14, mid=None):
    g = box(pg, sel + ' .ws-grip-dots'); sx, sy = g['x'] + g['w'] / 2, g['y'] + g['h'] / 2  # grab the grip by its dots
    pg.mouse.move(sx, sy); pg.mouse.down()
    for i in range(1, steps + 1):
        pg.mouse.move(sx + (to[0] - sx) * i / steps, sy + (to[1] - sy) * i / steps); pg.wait_for_timeout(16)
    seen = mid() if mid else None
    pg.mouse.up(); pg.wait_for_timeout(500); return seen

def devices_inside_map(pg):
    return pg.evaluate("""()=>{const m=document.querySelector('.map-stage').getBoundingClientRect();
      return [...document.querySelectorAll('svg.builder-diagram [data-device] > [role=button]')].every(e=>{const r=e.getBoundingClientRect();return r.left>=m.left-2&&r.right<=m.right+2&&r.top>=m.top-2&&r.bottom<=m.bottom+2;})}""")

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        pg.evaluate("localStorage.removeItem('atlas.layout.v1')"); pg.reload(); pg.wait_for_selector('main.builder')
        L.load('Inter-VLAN routing'); pg.wait_for_timeout(900)

        # 1. clean default on a wide desktop: device library docked left, tools beside it, map in the middle, configure right
        t, m = box(pg, '.ws-tray'), box(pg, '.map-stage')
        assert t and abs(t['x']) < 2 and t['h'] > 700 and abs(m['x'] - t['r']) < 2, (t, m)
        assert box(pg, '.ws-tray.ws-dock.edge-left') and pg.locator('.ws-tray .dtray-tile').count() > 4
        assert box(pg, '.ws-rail')['x'] >= t['r'] - 2, (box(pg, '.ws-rail'), t)
        assert devices_inside_map(pg), 'devices sit beside the library, not under it'

        # 2. drag the tray grip to the bottom edge: snap zones show while dragging, it docks along the bottom, the map reflows above
        grip = '.ws-tray > .ws-grip'
        seen = drag(pg, grip, (700, 890), mid=lambda: pg.evaluate("[...document.querySelectorAll('.ws-snap-zone.on')].map(z=>z.textContent)"))
        assert seen == ['Dock bottom'], seen
        t, m = box(pg, '.ws-tray'), box(pg, '.map-stage')
        bar = pg.locator('.bottom-dock').bounding_box(); assert abs(bar['y'] + bar['height'] - 900) < 2 and abs(t['b'] - bar['y']) < 2 and abs(m['b'] - t['y']) < 2, (t, m, bar)  # v77: the CLI bar is under the tray
        pg.wait_for_timeout(500); assert devices_inside_map(pg), 'map refits above the docked tray'

        # 3. back to the left; resize the docked tray by its inner border: wider tray, tiles reflow into more columns
        drag(pg, grip, (30, 450)); t = box(pg, '.ws-tray'); assert abs(t['x']) < 2 and t['h'] > 700, t
        cols = lambda: pg.evaluate("new Set([...document.querySelectorAll('.tray-strip .dtray-tile')].slice(0,12).map(e=>Math.round(e.getBoundingClientRect().left))).size")
        c0, w0 = cols(), t['w']; h = box(pg, '.ws-tray > .ws-resize.h-e')
        pg.mouse.move(h['x'] + 3, h['y'] + 200); pg.mouse.down(); pg.mouse.move(h['x'] + 160, h['y'] + 200, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
        assert box(pg, '.ws-tray')['w'] > w0 + 140 and cols() > c0, (box(pg, '.ws-tray'), c0, cols())

        # 4. drag it into the middle: it floats as a window; resize from the bottom-right corner
        drag(pg, grip, (700, 300))
        f = box(pg, '.ws-tray.ws-float'); assert f and f['x'] > 300, f
        c = box(pg, '.ws-tray.ws-float > .ws-resize.h-se'); pg.mouse.move(c['x'] + 7, c['y'] + 7); pg.mouse.down(); pg.mouse.move(c['x'] + 127, c['y'] + 87, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
        f2 = box(pg, '.ws-tray.ws-float'); assert f2['w'] > f['w'] + 100 and f2['h'] > f['h'] + 60, (f, f2)
        assert abs(box(pg, '.map-stage')['b'] - pg.locator('.bottom-dock').bounding_box()['y']) < 2, 'a floating tray gives the map the whole height, down to the CLI bar'
        pg.screenshot(path=str(ART / 'atlas-v38-tray-float.png'))

        # 5. keyboard: the grip's menu → Move with arrow keys → arrows move the window, Enter finishes
        pg.locator(grip).focus(); pg.keyboard.press('Enter')
        pg.get_by_role('menu', name='Device tray layout').get_by_role('menuitemradio', name='Move with arrow keys').click()
        x0 = box(pg, '.ws-tray.ws-float')['x']
        for _ in range(3): pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(60)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
        assert abs(box(pg, '.ws-tray.ws-float')['x'] - (x0 + 30)) < 3

        # 6. persistence: a reload keeps the floating tray; double-click the grip docks it back home (left on a wide desktop)
        pg.reload(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(800)
        assert box(pg, '.ws-tray.ws-float'), 'layout persists'
        pg.locator('.ws-tray > .ws-grip .ws-grip-title').dblclick(); pg.wait_for_timeout(400)
        assert box(pg, '.ws-tray.ws-dock.edge-left')

        # 7. the configure window floats, resizes, maximizes / restores and pins back right
        L.load('Inter-VLAN routing'); pg.wait_for_timeout(700); L.select_device('SW1'); pg.wait_for_timeout(400)
        d0 = box(pg, '.ws-inspector'); assert d0 and abs(d0['r'] - 1440) < 2, d0
        L.menu('View', 'Workspace', 'Float configure'); pg.wait_for_timeout(500)
        f = box(pg, '.ws-inspector.ws-float'); assert f and abs(box(pg, '.map-stage')['r'] - 1440) < 2, (f, box(pg, '.map-stage'))
        drag(pg, '.ws-inspector > .ws-grip', (420, 150))
        assert box(pg, '.ws-inspector.ws-float')['x'] < f['x'] - 100
        c = box(pg, '.ws-inspector.ws-float > .ws-resize.h-w'); pg.mouse.move(c['x'] + 3, c['y'] + 50); pg.mouse.down(); pg.mouse.move(c['x'] - 77, c['y'] + 50, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
        f3 = box(pg, '.ws-inspector.ws-float'); assert f3['w'] > 470, f3
        expect(pg.get_by_role('tab', name='Config', exact=True)).to_be_visible()  # the inspector still works inside the window
        pg.get_by_role('button', name='Maximize configure window').click(); pg.wait_for_timeout(300)
        mx = box(pg, '.ws-inspector.ws-max'); assert mx['w'] > 1400 and mx['h'] > 800, mx
        pg.screenshot(path=str(ART / 'atlas-v38-configure-max.png'))
        pg.get_by_role('button', name='Restore configure window').click(); pg.wait_for_timeout(300)
        assert abs(box(pg, '.ws-inspector.ws-float')['w'] - f3['w']) < 3, 'restore returns to the floating size'
        pg.get_by_role('button', name='Pin configure (dock right)').click(); pg.wait_for_timeout(400)
        assert abs(box(pg, '.ws-inspector.ws-dock')['r'] - 1440) < 2

        # 8. Reset layout restores the defaults
        L.menu('View', 'Workspace', 'Dock tray right'); pg.wait_for_timeout(300)
        L.menu('View', 'Workspace', 'Tools along the top'); pg.wait_for_timeout(300)
        r = box(pg, '.ws-rail'); assert r['w'] > r['h'], r
        for e in ['on the right', 'along the bottom', 'on the left']:  # QA P1-3: a compact rail on every edge, fully on screen
            L.menu('View', 'Workspace', f'Tools {e}'); pg.wait_for_timeout(300); r = box(pg, '.ws-rail')
            assert r['x'] >= 0 and r['r'] <= 1440 and r['y'] >= 0 and r['b'] <= 900 and max(r['w'], r['h']) < 400, (e, r)
        L.menu('View', 'Workspace', 'Reset layout'); pg.wait_for_timeout(400)
        assert box(pg, '.ws-tray.ws-dock.edge-left') and box(pg, '.ws-rail.ws-dock.edge-left')
        expect(L.status).to_contain_text('devices on the left')

        # 8b. a narrower desktop window keeps the library along the bottom by default
        pg.set_viewport_size({'width': 1100, 'height': 800}); pg.evaluate("localStorage.removeItem('atlas.layout.v1')"); pg.reload(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(600)
        assert box(pg, '.ws-tray.ws-dock.edge-bottom'), box(pg, '.ws-tray')

        # 9. a phone keeps the bottom sheets (no docking chrome)
        pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(500)
        assert pg.locator('.ws-grip').count() == 0 and L.no_hscroll()
        assert not L.errors, L.errors
        b.close()
    print('Workspace layout: dock/float tray, rail and configure window; snap zones; border and corner resize; tiles reflow; keyboard move; persistence; reset; map refit; phone sheets: passed')

if __name__ == '__main__':
    main()
