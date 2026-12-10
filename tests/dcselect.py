"""v42 Select vs Hand on the DC floor plan (browser): Select (V) — click selects a cabinet; a drag on empty floor draws a
box: left→right picks positions fully inside, right→left everything it touches; Shift adds, Alt removes; dragging a
selected cabinet moves the rows holding the selection by whole 0.6 m tiles; Delete removes the selection (Ctrl+Z undoes);
Ctrl+A selects every position, Esc clears. Hand (H) or Space held — dragging pans, cabinets are never moved or selected."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg, 'datacenter'); pg.set_default_timeout(8000)
        L.view('floor'); pg.wait_for_timeout(800)
        pg.get_by_role('button', name='Build data center').click(); pg.wait_for_timeout(1500)
        def model():
            s = next(x for x in L.board()['sites'] if x.get('kind') == 'datacenter'); return s['dc']
        def cabs():
            return pg.evaluate("[...document.querySelectorAll('svg.dc-svg g.dc-cab[data-slot]')].map(e=>{const r=e.querySelector('rect').getBoundingClientRect();return [e.getAttribute('data-slot'),r.left,r.top,r.right,r.bottom]})")
        def drag(x0, y0, x1, y1, mods=None, steps=10):
            if mods: pg.keyboard.down(mods)
            pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x1, y1, steps=steps); pg.mouse.up(); pg.wait_for_timeout(350)
            if mods: pg.keyboard.up(mods)
        count = lambda: int(pg.locator('.dc-selbar .sb-count b').inner_text()) if pg.locator('.dc-selbar').count() else 0
        sel_n = lambda: pg.locator('svg.dc-svg g.dc-cab.msel').count()
        c = cabs(); n_all = len(c); assert n_all >= 8, n_all
        X0, Y0 = min(r[1] for r in c) - 12, min(r[2] for r in c) - 12; X1, Y1 = max(r[3] for r in c) + 12, max(r[4] for r in c) + 12
        # 1. window (left→right) over everything: every position
        drag(X0, Y0, X1, Y1); assert count() == n_all, (count(), n_all)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert sel_n() == 0
        # 2. window over the left half of the first row's first cabinet picks nothing; crossing over it picks it
        r0 = min(c, key=lambda r: (round(r[2]), r[1])); mx = (r0[1] + r0[3]) / 2
        drag(r0[1] - 10, r0[2] - 8, mx, r0[4] + 8); assert sel_n() == 0, 'window needs the whole cabinet'
        drag(mx, r0[4] + 8, r0[1] - 10, r0[2] - 8); assert sel_n() == 1, 'crossing picks what it touches'
        # 3. Shift adds, Alt removes (box)
        # (use the last row: the selected cabinet's callout sits beside the first row)
        yl = max(r[2] for r in c); row = sorted([r for r in c if abs(r[2] - yl) < 2], key=lambda r: r[1])
        drag(row[1][1] - 7, row[1][4] + 8, row[2][3] + 7, row[2][2] - 8, 'Shift'); assert sel_n() == 3, sel_n()
        drag(row[2][1] - 7, row[2][4] + 8, row[2][3] + 7, row[2][2] - 8, 'Alt'); assert sel_n() == 2, sel_n()
        # 4. Ctrl+A, then drag one selected cabinet: every row moves by the same whole number of tiles
        pg.keyboard.press('Control+a'); pg.wait_for_timeout(250); assert count() == n_all
        xs0 = [r['x'] for h in model()['halls'] for r in h['rows']]
        cx, cy = (r0[1] + r0[3]) / 2, (r0[2] + r0[4]) / 2; tile_px = (r0[3] - r0[1])  # a 600 mm cabinet is one tile wide
        drag(cx, cy, cx + tile_px * 1.1, cy, steps=12); pg.wait_for_timeout(300)
        xs1 = [r['x'] for h in model()['halls'] for r in h['rows']]
        dx = [round(a - b0, 2) for a, b0 in zip(xs1, xs0)]; assert len(set(dx)) == 1 and abs(dx[0] - .6) < 1e-6, dx
        expect(L.status).to_contain_text('Moved rows')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(500); assert [r['x'] for h in model()['halls'] for r in h['rows']] == xs0, 'undo restores the move'
        # 5. Delete key removes a selection; Ctrl+Z restores it
        pg.keyboard.press('Escape'); c = cabs(); row = sorted([r for r in c if abs(r[2] - r0[2]) < 2], key=lambda r: r[1])
        drag(row[0][1] - 7, row[0][4] + 8, row[1][3] + 7, row[0][2] - 8); assert count() == 2, sel_n()
        n0 = sum(len(r['racks']) for h in model()['halls'] for r in h['rows'])
        pg.keyboard.press('Delete'); pg.wait_for_timeout(500); assert sum(len(r['racks']) for h in model()['halls'] for r in h['rows']) == n0 - 2
        expect(L.status).to_contain_text('Deleted 2 cabinet positions')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(500); assert sum(len(r['racks']) for h in model()['halls'] for r in h['rows']) == n0
        # 6. the bar's Delete does the same
        drag(row[0][1] - 7, row[0][4] + 8, row[1][3] + 7, row[0][2] - 8); pg.locator('.dc-selbar .sb-del').click(); pg.wait_for_timeout(400)
        assert sum(len(r['racks']) for h in model()['halls'] for r in h['rows']) == n0 - 2; pg.keyboard.press('Control+z'); pg.wait_for_timeout(500)
        # 7. Hand (H): dragging a cabinet pans the plan, never moves or selects
        pg.keyboard.press('Escape'); pg.locator('svg.dc-svg').hover(); pg.keyboard.press('Alt+h'); pg.wait_for_timeout(200)
        assert pg.locator('svg.dc-svg').get_attribute('data-nav') == 'pan'
        xs0 = [r['x'] for h in model()['halls'] for r in h['rows']]; c = cabs(); r1 = c[3]; b0 = r1[1]
        drag((r1[1] + r1[3]) / 2, (r1[2] + r1[4]) / 2, (r1[1] + r1[3]) / 2 + 150, (r1[2] + r1[4]) / 2 + 60); pg.wait_for_timeout(400)
        assert [r['x'] for h in model()['halls'] for r in h['rows']] == xs0, 'Hand never moves cabinets'
        assert sel_n() == 0 and abs(next(x for x in cabs() if x[0] == r1[0])[1] - b0) > 50, 'Hand pans'
        # 8. Space held from Select: pans, no box
        pg.keyboard.press('Alt+v'); pg.wait_for_timeout(150); assert pg.locator('svg.dc-svg').get_attribute('data-nav') == 'select'
        c = cabs(); b0 = c[0][1]; pg.keyboard.down('Space'); pg.wait_for_timeout(120); assert pg.locator('svg.dc-svg').get_attribute('data-nav') == 'pan'
        drag(X1 + 40, Y1 + 30, X1 - 160, Y1 - 40); pg.keyboard.up('Space'); pg.wait_for_timeout(400)
        assert sel_n() == 0 and abs(cabs()[0][1] - b0) > 50 and pg.locator('svg.dc-svg').get_attribute('data-nav') == 'select'
        assert not L.errors, L.errors
        b.close()
    print(f'DC floor Select vs Hand ({n_all} positions): window/crossing box, Shift add, Alt remove, Ctrl+A, group move by tiles + undo, Delete key + bar + undo, Hand pans without moving, Space-pan: passed')

if __name__ == '__main__':
    main()
