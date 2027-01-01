"""v36 zoom / pan behaviour + perf check (browser): the map owns its wheel, zoom is cursor-anchored and proportional, a sideways
swipe pans, a whole gesture commits once, buttons glide, pan and wheel compose, and the post-zoom settle stays short."""
import math, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
PROBE = r"""(()=>{const P=window.__z={vb:0,lt:[],rec:false};
 const arm=()=>{const sv=document.querySelector('svg.builder-diagram');if(!sv){setTimeout(arm,200);return;}
  new MutationObserver(r=>{if(P.rec)for(const m of r)if(m.attributeName==='viewBox')P.vb++;}).observe(sv,{attributes:true,attributeFilter:['viewBox']});};
 arm();try{new PerformanceObserver(l=>{if(P.rec)for(const e of l.getEntries())P.lt.push(e.duration);}).observe({type:'longtask'});}catch(e){}
 P.start=()=>{P.vb=0;P.lt=[];P.tf=false;P.rec=true;const sv=document.querySelector('svg.builder-diagram');const loop=()=>{if(!P.rec)return;if(sv&&/scale/.test(sv.style.transform))P.tf=true;requestAnimationFrame(loop);};requestAnimationFrame(loop);};P.stop=()=>{P.rec=false;return {vb:P.vb,lt:P.lt,tf:P.tf};};})()"""

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(10000)
        L.load('Campus core / access'); pg.wait_for_timeout(1500); pg.wait_for_function("()=>!document.querySelector('.builder-diagram.cam-live')", timeout=20000); pg.wait_for_timeout(700); pg.evaluate(PROBE); pg.wait_for_timeout(300)  # the opening fit has landed
        vb = lambda: [float(x) for x in pg.evaluate("document.querySelector('svg.builder-diagram').getAttribute('viewBox')").split()]
        tf = lambda: pg.evaluate("document.querySelector('svg.builder-diagram').style.transform")
        def settled(ms=4000):  # the camera commits once the gesture rests (longer on a slow / loaded machine)
            pg.wait_for_function("()=>document.querySelector('svg.builder-diagram').style.transform===''", timeout=ms); pg.wait_for_timeout(100)
        def centre(n):
            r = pg.get_by_role('button', name=f'Select {n}', exact=True).bounding_box(); return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2

        # 1. ctrl+wheel / pinch is cancelled by the map (no page zoom); a plain wheel too (no page scroll / history swipe)
        prevented = pg.evaluate("""()=>{const sv=document.querySelector('svg.builder-diagram'),r=sv.getBoundingClientRect();
          return [true,false].map(c=>{const e=new WheelEvent('wheel',{deltaY:-2,ctrlKey:c,cancelable:true,bubbles:true,clientX:r.left+300,clientY:r.top+200});sv.dispatchEvent(e);return e.defaultPrevented;});}""")
        assert prevented == [True, True], f'wheel not cancelled by the map: {prevented}'
        pg.wait_for_timeout(500)

        # 2. cursor-anchored wheel zoom, one commit for the whole burst, transform cleared after the settle
        cx, cy = (float(int(v)) for v in centre('access-1')); pg.mouse.move(cx, cy); w0 = vb()[2]  # whole pixels: a wheel event carries no fraction, and the zoom would multiply it
        to_map = "([x,y])=>{const sv=document.querySelector('svg.builder-diagram'),p=sv.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(sv.getScreenCTM().inverse());return [q.x,q.y];}"
        to_scr = "([x,y])=>{const sv=document.querySelector('svg.builder-diagram'),p=sv.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(sv.getScreenCTM());return [q.x,q.y];}"
        anchor = pg.evaluate(to_map, [cx, cy])
        pg.evaluate('window.__z.start()')
        for _ in range(8): pg.mouse.wheel(0, -100); pg.wait_for_timeout(30)
        assert 'scale' in tf(), 'the gesture is painted on the compositor layer'
        settled(); st = pg.evaluate('window.__z.stop()')
        nx, ny = pg.evaluate(to_scr, anchor); drift = math.hypot(nx - cx, ny - cy)  # the map point that was under the pointer
        assert drift < 0.5, f'zoom not anchored at the cursor: {drift:.1f}px'
        assert st['vb'] <= 2, f'a wheel burst committed {st["vb"]} times (want 1)'
        assert tf() == '', 'transform left behind after settle'
        assert w0 / vb()[2] > 2, f'8 notches should zoom > ×2 (got ×{w0 / vb()[2]:.2f})'
        settle = max(st['lt'] or [0]); assert settle < 400, f'post-zoom long task {settle:.0f} ms'
        print(f'wheel: drift {drift:.1f}px, {st["vb"]} commit(s), settle long task {settle:.0f} ms')

        # 3. proportional pinch: 20 × ctrl-wheel of -2 is a gentle zoom (×≈1.5), not ×9
        z0 = vb()[2]; pg.keyboard.down('Control')
        for _ in range(20): pg.mouse.wheel(0, -2); pg.wait_for_timeout(8)
        pg.keyboard.up('Control'); settled(); f = z0 / vb()[2]
        assert 1.25 < f < 1.8, f'pinch factor ×{f:.2f}'

        # 4. two-finger sideways swipe pans (no zoom change)
        v1 = vb()
        for _ in range(6): pg.mouse.wheel(60, 0); pg.wait_for_timeout(16)
        settled(); v2 = vb()
        assert abs(v2[2] - v1[2]) < 1e-6 and v2[0] > v1[0] + 20, f'sideways swipe should pan: {v1} -> {v2}'

        # 5. zoom buttons glide (compositor transform mid-way) and land on ×1.2, one commit each
        if not pg.get_by_role('button', name='Zoom in', exact=True).count(): pg.get_by_role('button', name='More map tools').click()
        for _ in range(3): pg.get_by_role('button', name='Zoom out', exact=True).last.click(); pg.wait_for_timeout(300)  # steps 2 and 3 can end at the closest zoom
        settled(); z0 = vb()[2]; same = 0  # the last click's glide can start late on a busy machine: the start is where the map has stood for 0.6 s
        for _ in range(80):
            pg.wait_for_timeout(100); z = vb()[2]; same = same + 1 if z == z0 and tf() == '' else 0; z0 = z
            if same >= 6: break
        pg.evaluate('window.__z.start()'); pg.get_by_role('button', name='Zoom in', exact=True).last.click()
        # on a loaded machine the glide can start a few frames after the click: wait for the camera to land, then for the settle
        pg.wait_for_function("w=>Math.abs(w/parseFloat(document.querySelector('svg.builder-diagram').getAttribute('viewBox').split(' ')[2])-1.2)<.01", arg=z0, timeout=8000)
        settled(); st = pg.evaluate('window.__z.stop()')
        assert st['tf'] and abs(z0 / vb()[2] - 1.2) < .01 and st['vb'] <= 2, f'zoom button: glided on the layer {st["tf"]}, ×{z0 / vb()[2]:.3f}, {st["vb"]} commits'

        # 6. a wheel notch during a pan drag composes with it (no jump back, no lost pan)
        v1 = vb()
        # an empty stretch of map, 240 px wide: a press on a device would move the device
        sx, sy = pg.evaluate('''()=>{const s=document.querySelector('svg.builder-diagram'),r=s.getBoundingClientRect(),blank=(x,y)=>{const e=document.elementFromPoint(x,y);return e===s||Boolean(e?.dataset?.bg)};
          for(let y=r.bottom-50;y>r.top+40;y-=10)for(let x=r.left+60;x<r.right-280;x+=10){let ok=true;for(let d=0;d<=240&&ok;d+=20)ok=blank(x+d,y);if(ok)return [x,y]}return [r.left+40,r.bottom-50]}''')
        pg.mouse.move(sx, sy); pg.mouse.down()
        for i in range(8): pg.mouse.move(sx + i * 20, sy); pg.wait_for_timeout(16)
        pg.mouse.wheel(0, -100); pg.wait_for_timeout(40)
        for i in range(8, 12): pg.mouse.move(sx + i * 20, sy); pg.wait_for_timeout(16)
        pg.mouse.up(); settled(); v2 = vb()
        assert v2[2] < v1[2] * .95, f'wheel during pan was dropped: {v1} -> {v2}'
        assert tf() == '', 'transform left behind after pan+wheel'

        # 7. the rack elevation (GB300 pod): far-tier silhouettes at fit, culled detail when zoomed in, one commit per zoom
        pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Data Center', exact=True).click(); pg.wait_for_timeout(800); L.load('GB300 AI pod · 144 GPUs'); pg.wait_for_timeout(2500)
        n_fit = pg.evaluate("document.querySelectorAll('svg.builder-diagram *').length")
        bb = pg.locator('svg.builder-diagram').bounding_box(); pg.mouse.move(bb['x'] + bb['width'] * .3, bb['y'] + bb['height'] * .5)
        pg.evaluate('window.__z.start()')
        for _ in range(10): pg.mouse.wheel(0, -100); pg.wait_for_timeout(30)
        settled(); st = pg.evaluate('window.__z.stop()'); n_in = pg.evaluate("document.querySelectorAll('svg.builder-diagram *').length")
        assert st['vb'] <= 2, f'DC zoom committed {st["vb"]} times'
        assert n_fit < 6000, f'at fit the elevation draws far-tier silhouettes ({n_fit} nodes; full detail is ~20k)'
        assert n_in < 12000, f'zoomed in, off-screen racks are culled ({n_in} nodes)'
        print(f'DC elevation: {n_fit} nodes at fit → {n_in} zoomed in; {st["vb"]} commit(s); longest task {max(st["lt"] or [0]):.0f} ms')
        assert not L.errors, L.errors
        b.close()
    print('Zoom/pan: owned wheel, cursor anchor, proportional pinch, swipe pans, one commit per gesture, glides, pan+wheel compose, DC culling: passed')

main()
