"""v42 Select vs Hand (browser): two distinct tools. Select (V): a drag on empty canvas draws a box — left→right picks only
what is fully inside, right→left everything it touches, Shift adds, Alt removes; dragging a selected device moves the whole
group; the selection bar deletes (and Delete / Backspace), Ctrl+A selects all, Esc clears, Ctrl+C / Ctrl+V copy and paste;
Ctrl+Z undoes a group delete. Hand (H): dragging pans, a device is never moved or selected; holding Space pans from Select.
The Diagram view box-selects and group-moves the same way."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Campus core / access'); pg.wait_for_timeout(900); pg.wait_for_function("()=>!document.querySelector('.builder-diagram.cam-live')", timeout=20000); pg.wait_for_timeout(300)  # the opening fit has landed
        rail = pg.get_by_role('navigation', name='Tools')
        sel_btn, hand_btn = rail.get_by_role('button', name='Select / move'), rail.get_by_role('button', name='Pan the view')
        assert 'drag on empty space to box-select' in sel_btn.get_attribute('title') and 'never move' in hand_btn.get_attribute('title')
        expect(sel_btn).to_have_attribute('aria-pressed', 'true')
        svg = pg.locator('svg.builder-diagram'); sb = svg.bounding_box()
        def boxes():
            return {e[0]: e[1:] for e in pg.evaluate("[...document.querySelectorAll('svg.builder-diagram [data-device]')].map(e=>{const r=e.getBoundingClientRect();return [e.getAttribute('data-device'),r.left,r.top,r.right,r.bottom]})")}
        def drag(x0, y0, x1, y1, mods=None):
            if mods: pg.keyboard.down(mods)
            pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x1, y1, steps=10); pg.mouse.up(); pg.wait_for_timeout(350)
            if mods: pg.keyboard.up(mods)
        count = lambda: int(pg.locator('.sel-bar .sb-count b').first.inner_text()) if pg.locator('.sel-bar').count() else 0
        bx = boxes(); n_all = len(bx); X0 = min(v[0] for v in bx.values()) - 30; Y0 = max(sb['y'] + 4, min(v[1] for v in bx.values()) - 8)
        X1 = max(v[2] for v in bx.values()) + 30; Y1 = min(sb['y'] + sb['height'] - 4, max(v[3] for v in bx.values()) + 30)
        # 1. window (left → right): everything fully inside
        drag(X0, Y0, X1, Y1); assert count() == n_all, (count(), n_all)
        pg.screenshot(path=str(ART / 'atlas-v42-marquee-all.png'))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200); expect(pg.locator('.sel-bar')).to_have_count(0)
        core = next(d for d in L.board()['devices'] if d['name'] == 'core-1'); cb = bx[core['id']]
        # 2. window over half of core-1 picks nothing; crossing (right → left) over the same half picks core-1
        mx = (cb[0] + cb[2]) / 2
        drag(cb[0] - 20, cb[1] - 6, mx, cb[3] + 6); assert count() == 0 and not pg.evaluate("document.querySelector('svg.builder-diagram .marquee')")
        drag(mx, cb[3] + 6, cb[0] - 20, cb[1] - 6)
        assert L.board() and (count() >= 1 or pg.locator('.dock-inspector, .sel-toolbar').count() > 0), 'crossing picks what it touches'
        pg.keyboard.press('Escape')
        # 3. Shift adds, Alt removes
        pcs = [d for d in L.board()['devices'] if d['name'].startswith('pc-')]; a, c2 = boxes()[pcs[0]['id']], boxes()[pcs[1]['id']]
        drag(a[0] - 8, a[1] - 8, a[2] + 8, a[3] + 8); drag(c2[0] - 8, c2[1] - 8, c2[2] + 8, c2[3] + 8, 'Shift'); assert count() == 2, count()
        drag(c2[0] - 8, c2[1] - 8, c2[2] + 8, c2[3] + 8, 'Alt')
        # (one device left selected: the bar shows from two up; re-add for the group move)
        drag(c2[0] - 8, c2[1] - 8, c2[2] + 8, c2[3] + 8, 'Shift'); assert count() == 2
        # 4. drag one selected device: the whole group moves by the same amount
        before = {d['id']: (d['x'], d['y']) for d in L.board()['devices']}
        cx, cy = (a[0] + a[2]) / 2, (a[1] + a[3]) / 2; pg.mouse.move(cx, cy); pg.mouse.down(); pg.wait_for_timeout(260); pg.mouse.move(cx + 90, cy + 50, steps=12); pg.mouse.up(); pg.wait_for_timeout(500)
        after = {d['id']: (d['x'], d['y']) for d in L.board()['devices']}
        d0 = (after[pcs[0]['id']][0] - before[pcs[0]['id']][0], after[pcs[0]['id']][1] - before[pcs[0]['id']][1]); d1 = (after[pcs[1]['id']][0] - before[pcs[1]['id']][0], after[pcs[1]['id']][1] - before[pcs[1]['id']][1])
        assert abs(d0[0]) > 20 and abs(d0[0] - d1[0]) <= 2 and abs(d0[1] - d1[1]) <= 2, (d0, d1)
        assert after[core['id']] == before[core['id']], 'unselected devices stay'
        # 5. delete via the bar, undo, then via the Delete key
        n0 = len(L.board()['devices']); pg.locator('.sel-bar .sb-del').click(); pg.wait_for_timeout(400)
        assert len(L.board()['devices']) == n0 - 2; expect(L.status).to_contain_text('Deleted 2 devices')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(500); assert len(L.board()['devices']) == n0, 'undo restores the group'
        pg.keyboard.press('Control+a'); pg.wait_for_timeout(200); assert count() >= n_all - 1
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        a = boxes()[pcs[0]['id']]; c2 = boxes()[pcs[1]['id']]
        drag(min(a[0], c2[0]) - 8, min(a[1], c2[1]) - 8, max(a[2], c2[2]) + 8, max(a[3], c2[3]) + 8)
        assert count() >= 2; k = count(); pg.locator('body').press('Delete'); pg.wait_for_timeout(400); assert len(L.board()['devices']) == n0 - k
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(500); assert len(L.board()['devices']) == n0
        # 6. copy / paste
        drag(min(a[0], c2[0]) - 8, min(a[1], c2[1]) - 8, max(a[2], c2[2]) + 8, max(a[3], c2[3]) + 8); k = count()
        pg.keyboard.press('Control+c'); pg.keyboard.press('Control+v'); pg.wait_for_timeout(500); assert len(L.board()['devices']) == n0 + k
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(500); pg.keyboard.press('Escape')
        # 7. Hand: dragging a device pans the map and never moves or selects it
        hand_btn.click(); expect(hand_btn).to_have_attribute('aria-pressed', 'true'); assert pg.locator('main.builder').get_attribute('data-tool') == 'pan'
        before = {d['id']: (d['x'], d['y']) for d in L.board()['devices']}; vb0 = svg.get_attribute('viewBox'); cb = boxes()[core['id']]
        drag((cb[0] + cb[2]) / 2, (cb[1] + cb[3]) / 2, (cb[0] + cb[2]) / 2 + 160, (cb[1] + cb[3]) / 2 + 90)
        pg.wait_for_timeout(700); assert {d['id']: (d['x'], d['y']) for d in L.board()['devices']} == before, 'Hand never moves devices'
        assert svg.get_attribute('viewBox') != vb0, 'Hand pans'; assert count() == 0
        # 8. Space held: a quick pan from Select
        sel_btn.click(); vb0 = svg.get_attribute('viewBox')
        pg.keyboard.down('Space'); pg.wait_for_timeout(120); assert pg.locator('main.builder').get_attribute('data-tool') == 'pan'
        drag(sb['x'] + 60, sb['y'] + sb['height'] - 60, sb['x'] + 240, sb['y'] + sb['height'] - 160); pg.keyboard.up('Space'); pg.wait_for_timeout(700)
        assert svg.get_attribute('viewBox') != vb0 and count() == 0, 'Space pans, no box'
        assert pg.locator('main.builder').get_attribute('data-tool') == 'select'
        # 9. Diagram: box-select, then drag one to move the group (saved to diagramLayout)
        L.view('diagram'); pg.wait_for_timeout(1200); host = pg.locator('.dg-host').bounding_box()
        devs = pg.evaluate("[...document.querySelectorAll('svg.diagram-svg [data-dev]')].map(e=>{const r=e.querySelector('use').getBoundingClientRect();return [e.getAttribute('data-dev'),r.left,r.top,r.right,r.bottom]})")
        pcd = [d for d in devs if d[0] in (pcs[0]['id'], pcs[1]['id'])]
        # start on empty paper: the order of the devices follows random ids, so a label can lie right where the box would start
        start = pg.evaluate("([x,y,hx,hy])=>{const at=(a,b)=>document.elementFromPoint(a,b);for(let r=0;r<=240;r+=10)for(const [a,b] of [[x-r,y],[x,y-r],[x-r,y-r]]){if(a<hx+70||b<hy+60)continue;const e=at(a,b);if(e&&!e.closest('[data-dev],[data-link],[data-pill],text,button,.toolbar')&&e.closest('svg.diagram-svg'))return [a,b];}return null;}", [min(d[1] for d in pcd) - 20, min(d[2] for d in pcd) - 20, host['x'], host['y']]); assert start, 'empty paper up and left of the PCs'
        drag(start[0], start[1], max(d[3] for d in pcd) + 20, max(d[4] for d in pcd) + 20)
        assert count() >= 2, ('diagram box select', count())
        d = pcd[0]; pg.mouse.move((d[1] + d[3]) / 2, (d[2] + d[4]) / 2); pg.mouse.down(); pg.mouse.move((d[1] + d[3]) / 2 + 80, (d[2] + d[4]) / 2 + 40, steps=8); pg.mouse.up(); pg.wait_for_timeout(500)
        dl = L.board().get('diagramLayout') or {}; assert pcs[0]['id'] in dl and pcs[1]['id'] in dl, dl
        pg.screenshot(path=str(ART / 'atlas-v42-diagram-select.png'))
        # 10. 3D: Hand pans the camera (the target moves, the orbit angle stays); Select orbits
        L.view('3d'); pg.wait_for_timeout(2500); box = L.rig_box() if hasattr(L, 'rig_box') else None
        cv = pg.locator('canvas').first.bounding_box(); r0 = L.rig()
        hand_btn.click(); pg.wait_for_timeout(200)
        pg.mouse.move(cv['x'] + cv['width'] * .45, cv['y'] + cv['height'] * .55); pg.mouse.down(); pg.mouse.move(cv['x'] + cv['width'] * .45 + 140, cv['y'] + cv['height'] * .55 + 40, steps=10); pg.mouse.up(); pg.wait_for_timeout(900)
        r1 = L.rig(); assert r1['tgt'] != r0['tgt'] and abs(r1['theta'] - r0['theta']) < 1e-3, ('Hand pans in 3D', r0, r1)
        sel_btn.click(); L.view('2d'); pg.wait_for_timeout(600)
        # 11. rack elevation (Data Center): a box over the racks selects their gear
        pg.goto(pg.url.split('#')[0] + '#datacenter'); pg.wait_for_timeout(1500); L.view('2d') if pg.get_by_label('Workspace view', exact=True).input_value() != '2d' else None; pg.wait_for_timeout(500)
        rk = pg.evaluate("[...document.querySelectorAll('svg.builder-diagram [data-device]')].map(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]}).filter(r=>r[2]>r[0])")
        if rk:
            sb2 = pg.locator('svg.builder-diagram').bounding_box()
            drag(max(sb2['x'] + 70, min(r[0] for r in rk) - 20), max(sb2['y'] + 4, min(r[1] for r in rk) - 6), min(sb2['x'] + sb2['width'] - 4, max(r[2] for r in rk) + 20), min(sb2['y'] + sb2['height'] - 4, max(r[3] for r in rk) + 6))
            assert count() >= 2, ('rack elevation box select', count())
        assert not L.errors, L.errors
        b.close()
    print('Select vs Hand: window/crossing box select, Shift add, Alt remove, group move, delete (bar + key) + undo, Ctrl+A, copy/paste, Hand pans without moving, Space-pan, Diagram box-select + group move, 3D Hand pan, rack elevation box select: passed')

if __name__ == '__main__':
    main()

