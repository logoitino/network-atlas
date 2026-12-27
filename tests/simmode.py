"""Owner bug (v47/v48): Realtime ↔ Simulation always comes back to the normal map with the bottom dock at a sane size — from the
2D map after loading a lab, the 3D bench and the Data Center, at desktop and narrow widths, even when a dock height saved on a
taller window (or dragged out) no longer fits."""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright

def stage(pg):
    return pg.evaluate("""(()=>{const r=e=>e?e.getBoundingClientRect():null;const st=r(document.querySelector('main.builder .map-stage'))||r(document.querySelector('main.builder canvas'));
      const d=r(document.querySelector('main.builder .bottom-dock'));return {stage:st?Math.round(st.height):0,dock:d?Math.round(d.height):0,vh:innerHeight}})()""")
with sync_playwright() as p:
    b = launch(p)
    for w, h, saved in ((1840, 1000, None), (1840, 1000, 1400), (1280, 720, 900), (1024, 700, None)):
        ctx = b.new_context(viewport={'width': w, 'height': h}); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        if saved: pg.add_init_script(f"localStorage.setItem('atlas.dock.h','{saved}')")
        L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(800)
        for view in ('2d', '3d', 'dc'):
            if view == '3d': L.view('3d'); pg.wait_for_timeout(1500)
            if view == 'dc': pg.goto(URL + '#datacenter'); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(1200)
            for i in range(3):
                for mode in ('Simulation', 'Realtime'):
                    pg.get_by_role('button', name=mode, exact=True).last.click(); pg.wait_for_timeout(450)
                    s = stage(pg)
                    assert s['stage'] >= min(200, h * .25), (w, h, saved, view, mode, i, s)
                    assert s['dock'] <= max(122, min(h * .6, h - 360)) + 2, (w, h, saved, view, mode, i, s)
            if view == '2d': assert pg.locator('svg.builder-diagram g[data-device]').count() >= 5, 'the map is drawn'
            assert pg.locator('main.builder .bottom-dock').get_attribute('data-dock-mode') == 'minimized', 'Realtime puts the dock back as it was (the slim bar)'
        assert not errs, errs[:3]
        ctx.close()
    # v49 dock window: minimize / pop out / move / resize / dock back / close / ⌘J, persisted; Simulation opens it at most 40 %
    for w, h in ((1280, 720), (1840, 1000)):
        ctx = b.new_context(viewport={'width': w, 'height': h}); pg = ctx.new_page(); L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(600)
        pg.get_by_role('button', name='Simulation', exact=True).last.click(); pg.wait_for_timeout(500)
        dk = pg.locator('main.builder .bottom-dock'); s = stage(pg)
        assert s['dock'] <= h * .4 + 2 and s['stage'] >= s['dock'], ('Simulation opens the dock ≤ 40 % and the map keeps ≥ half the column', w, h, s)
        pg.screenshot(path=f'/tmp/atlas/qa/v49/atlas-v49-dock-sim-{w}.png')
        dk.get_by_role('button', name='Minimize the bottom dock').click(); pg.wait_for_timeout(200)
        assert dk.get_attribute('data-dock-mode') == 'minimized' and dk.locator('.bd-body').count() == 0 and dk.bounding_box()['height'] < 60
        dk.get_by_role('button', name='Restore the bottom dock').click(); pg.wait_for_timeout(200); assert dk.get_attribute('data-dock-mode') == 'docked'
        dk.locator('.bd-body').click(position={'x': 20, 'y': 20}); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert dk.get_attribute('data-dock-mode') == 'minimized', 'Esc minimizes'
        dk.get_by_role('button', name='Restore the bottom dock').click(); dk.get_by_role('button', name='Pop out the bottom dock').click(); pg.wait_for_timeout(300)
        assert dk.get_attribute('data-dock-mode') == 'floating'; b0 = dk.bounding_box(); hd = dk.locator('.bd-grip').bounding_box()
        pg.mouse.move(hd['x'] + hd['width'] / 2, hd['y'] + hd['height'] / 2); pg.mouse.down(); pg.mouse.move(hd['x'] + hd['width'] / 2 - 200, hd['y'] + hd['height'] / 2 - 120, steps=6); pg.mouse.up(); pg.wait_for_timeout(200)
        b1 = dk.bounding_box(); assert abs(b1['x'] - (b0['x'] - 200)) < 6 and abs(b1['y'] - (b0['y'] - 120)) < 6, (b0, b1)
        cr = dk.locator('.bd-corner').bounding_box(); pg.mouse.move(cr['x'] + 8, cr['y'] + 8); pg.mouse.down(); pg.mouse.move(cr['x'] + 9000, cr['y'] + 9000, steps=4); pg.mouse.up(); pg.wait_for_timeout(200)
        b2 = dk.bounding_box(); assert b2['x'] + b2['width'] <= w and b2['y'] + b2['height'] <= h, ('the floating panel stays within the viewport', b2)
        assert stage(pg)['stage'] >= h * .5, 'a floating dock never shrinks the map'
        pg.screenshot(path=f'/tmp/atlas/qa/v49/atlas-v49-dock-float-{w}.png')
        pg.reload(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(900)
        # v51: a popped-out dock comes back popped out, where it was, after a reload — before anything reopens it
        assert dk.count() == 1 and dk.get_attribute('data-dock-mode') == 'floating', 'the floating dock is back after reload'
        b4 = dk.bounding_box(); assert abs(b4['x'] - b2['x']) < 4 and abs(b4['y'] - b2['y']) < 4, ('same place after reload', b2, b4)
        pg.get_by_role('button', name='Simulation', exact=True).last.dispatch_event('click'); pg.wait_for_timeout(400)  # (the test parked the panel over the mode switch)
        assert dk.get_attribute('data-dock-mode') == 'floating', 'the floating state persists'; b3 = dk.bounding_box(); pg.wait_for_timeout(400); b3 = dk.bounding_box(); assert abs(b3['x'] - b2['x']) < 4 and abs(b3['y'] - b2['y']) < 4, (b2, b3, pg.evaluate('JSON.stringify(Object.entries(localStorage).filter(([k])=>k.startsWith("atlas.dock.win")))'))
        dk.get_by_role('button', name='Dock the panel').click(); pg.wait_for_timeout(200); assert dk.get_attribute('data-dock-mode') == 'docked'
        # v51: Esc from the map minimizes the dock — but only after menus, dialogs and the selection have had their Esc
        mp = pg.locator('svg.builder-diagram'); pt = pg.evaluate('''()=>{const sv=document.querySelector('svg.builder-diagram'),r=sv.getBoundingClientRect();for(let y=r.top+20;y<r.bottom-20;y+=12)for(let x=r.left+60;x<r.right-60;x+=12){const e=document.elementFromPoint(x,y);if(e&&(e===sv||e.getAttribute('data-bg')==='1'))return [x,y];}return null}''')
        if pt:
            pg.mouse.click(*pt); pg.wait_for_timeout(200)
            # a menu first
            pg.mouse.click(*pt, button='right'); pg.wait_for_timeout(250); assert pg.locator('.context-menu').count() == 1
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert pg.locator('.context-menu').count() == 0 and dk.get_attribute('data-dock-mode') == 'docked', 'Esc closes the menu, not the dock'
            # then a selection (pick a device visible inside the map stage, clicking its chassis edge clear of cables/ports)
            sv_top = mp.bounding_box()['y']
            sb = next(bx for i in range(pg.locator('[role=button][aria-label^="Select "]').count()) if (bx := pg.locator('[role=button][aria-label^="Select "]').nth(i).bounding_box()) and bx['y'] >= sv_top + 8)
            pg.mouse.click(sb['x'] + 6, sb['y'] + sb['height'] / 2); pg.wait_for_timeout(300)
            for _ in range(4):  # selection, inspector, …: each Esc peels one layer and the dock stays put
                if pg.evaluate("!document.querySelector('.sel-chip,.dock-inspector,.sel-bar,.context-menu')"): break
                assert dk.get_attribute('data-dock-mode') == 'docked', 'the selection gets Esc before the dock'
                pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
            assert dk.get_attribute('data-dock-mode') == 'docked'
            # nothing pending: Esc on the map minimizes the dock
            pg.mouse.click(*pt); pg.wait_for_timeout(200); pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
            assert dk.get_attribute('data-dock-mode') == 'minimized', 'Esc from the map minimizes the dock when nothing else is pending'
            dk.get_by_role('button', name='Restore the bottom dock').click(); pg.wait_for_timeout(200)
        dk.get_by_role('button', name='Close the bottom dock').click(); pg.wait_for_timeout(200); assert dk.count() == 0
        pg.keyboard.press('Control+j'); pg.wait_for_timeout(200); assert dk.count() == 1 and dk.get_attribute('data-dock-mode') == 'docked'; pg.keyboard.press('Control+j'); pg.wait_for_timeout(200); assert dk.get_attribute('data-dock-mode') == 'minimized', '⌘J: panel ↔ bar'
        ctx.close()
    b.close()
print('Realtime ↔ Simulation ×3 from 2D (lab loaded), 3D bench and Data Center at 1840/1280/1024 px, incl. an oversized saved dock height: the map stays visible and the dock ≤ 60 % of the view; dock window minimize / Esc / pop out / move / resize within the viewport / persist / dock / close / ⌘J, Simulation ≤ 40 % at 1280×720 and 1840×1000: passed')
