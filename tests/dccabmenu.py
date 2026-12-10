"""v50 cabinet menu (browser): right-click a cabinet on the DC floor plan → the cabinet menu lists the rack's devices (top U
first) with Configure / CLI / Port / ⋯; Configure opens that device's inspector header (shared device-action model). The same
menu opens from a right-click on the cabinet in the 3D hall."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Campus core / access'); pg.wait_for_timeout(900)
        pg.goto(pg.url.split('#')[0] + '#datacenter'); pg.wait_for_timeout(1500); L.view('floor'); pg.wait_for_timeout(1200)
        pg.get_by_role('button', name='Adopt the racks on this board').click(); pg.wait_for_timeout(1500)
        bd = L.board(); rack = next(r for r in bd['racks'] if sum(1 for d in bd['devices'] if d.get('rack') == r['id']) >= 2)
        devs = sorted([d for d in bd['devices'] if d.get('rack') == rack['id']], key=lambda d: -d.get('unit', 0))
        site = next(s for s in bd['sites'] if s.get('kind') == 'datacenter')
        slot = next(s['id'] for h in site['dc']['halls'] for r in h['rows'] for s in r['racks'] if s.get('rackId') == rack['id'])
        cab = pg.locator(f'svg.dc-svg g.dc-cab[data-slot="{slot}"]'); bx = cab.bounding_box()
        # 1. right-click the cabinet: a menu listing its devices, top U first
        pg.mouse.click(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2, button='right'); pg.wait_for_timeout(300)
        menu = pg.locator('.dc-cabmenu[role=menu]'); expect(menu).to_have_count(1)
        listed = menu.locator('.dcm-dev').evaluate_all("els=>els.map(e=>e.getAttribute('data-device'))")
        assert listed == [d['id'] for d in devs], (listed, [d['id'] for d in devs])
        expect(menu.get_by_role('menuitem', name='Open rack elevation')).to_have_count(1)
        # 2. Esc closes it
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200); expect(menu).to_have_count(0)
        # 3. Configure on the second device: its inspector opens with its name in the header
        pg.mouse.click(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2, button='right'); pg.wait_for_timeout(300)
        target = devs[1] if len(devs) > 1 else devs[0]
        menu.locator(f'.dcm-dev[data-device="{target["id"]}"]').get_by_role('menuitem', name='Configure').click(); pg.wait_for_timeout(900)
        insp = pg.locator('.dock-inspector'); expect(insp).to_have_count(1)
        assert target['name'] in insp.get_attribute('aria-label') or target['name'] in insp.inner_text()[:200], insp.get_attribute('aria-label')
        expect(menu).to_have_count(0)
        # 4. the same menu from the 3D hall
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200); L.view('floor'); pg.wait_for_timeout(1200)
        pg.locator('.dc-seg.dc-dim button', has_text='3D').first.click(); pg.wait_for_timeout(3500)
        pg.evaluate("id=>document.querySelector('.dc3-host').__dc3d.selectRack(id)", rack['id']); pg.wait_for_timeout(1500)
        cv = pg.locator('.dc3-host canvas').bounding_box()
        # the selected cabinet is framed square-on in the middle of the view
        pg.mouse.click(cv['x'] + cv['width'] / 2, cv['y'] + cv['height'] * .45, button='right'); pg.wait_for_timeout(400)
        expect(menu).to_have_count(1); assert menu.locator('.dcm-dev').count() == len(devs)
        pg.keyboard.press('Escape')
        assert not L.errors, L.errors
        b.close()
    print(f'DC cabinet menu: right-click lists {len(devs)} devices (top U first), Esc closes, Configure opens the device inspector, 3D hall right-click opens the same menu: passed')

if __name__ == '__main__':
    main()
