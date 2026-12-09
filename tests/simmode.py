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
            assert pg.locator('main.builder .bottom-dock').count() == 0, 'Realtime puts the dock back as it was (closed)'
        assert not errs, errs[:3]
        ctx.close()
    b.close()
print('Realtime ↔ Simulation ×3 from 2D (lab loaded), 3D bench and Data Center at 1840/1280/1024 px, incl. an oversized saved dock height: the map stays visible and the dock ≤ 60 % of the view: passed')
