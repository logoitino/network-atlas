"""v49 hull re-check (browser): after World ▸ Open in Network Builder on each building, the multi-select bar never covers a
site's name plate, and the floating live-guide card (calm mode off) never covers one either."""
import json, os, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, ROOT
from playwright.sync_api import sync_playwright
ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas/qa/v49')); ART.mkdir(parents=True, exist_ok=True)
board = subprocess.run(['node', '--experimental-strip-types', str(ROOT / 'tests/world-sites-board.ts')], capture_output=True, text=True, check=True).stdout
CHK = """(()=>{const R=e=>e.getBoundingClientRect();const ov=(a,b)=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1;
 const plates=[...document.querySelectorAll('main.builder .site-plate')].map(e=>[e.textContent.slice(0,14),R(e)]).filter(p=>p[1].width>0);const o={};
 const bar=document.querySelector('main.builder .map-stage > .sel-bar');if(bar)o.bar=plates.filter(p=>ov(R(bar),p[1])).map(p=>p[0]);
 const lg=document.querySelector('main.builder .live-guide');if(lg)o.lg=plates.filter(p=>ov(R(lg),p[1])).map(p=>p[0]);return o})()"""
with sync_playwright() as p:
    b = launch(p); bad = []
    for calm in ('1', '0'):
        for site in ('Smith House', 'ISP POP'):
            ctx = b.new_context(viewport={'width': 1440, 'height': 900})
            ctx.add_init_script('if(!sessionStorage.getItem("s")){localStorage.setItem("network-atlas-builder-v1",' + json.dumps(board) + ');localStorage.setItem("atlas.calm","' + calm + '");sessionStorage.setItem("s","1");}')
            pg = ctx.new_page(); pg.set_default_timeout(15000); L = Lab(pg, 'world'); pg.wait_for_selector('.world-view'); pg.wait_for_timeout(800)
            c = pg.get_by_role('button', name='3D city', exact=True)
            if c.count(): c.click()
            pg.wait_for_selector('canvas.w3d-canvas'); pg.wait_for_timeout(2200)
            pg.locator('.w3d-label').filter(has_text=site).first.evaluate('e=>e.click()'); pg.wait_for_timeout(1400)
            pg.get_by_role('button', name='Open in Network Builder', exact=True).first.click(); pg.wait_for_function("()=>location.hash!=='#world'", timeout=10000); pg.wait_for_timeout(3000)
            r = pg.evaluate(CHK)
            if calm == '0':  # clear the selection: the live guide shows its next suggestion
                pg.keyboard.press('Escape'); pg.wait_for_timeout(1800); r2 = pg.evaluate(CHK); r['lg'] = r2.get('lg', r.get('lg')); r['lg_shown'] = 'lg' in r2
            print(site, 'calm' if calm == '1' else 'full', r)
            if r.get('bar') or r.get('lg'): bad.append((site, calm, r))
            pg.screenshot(path=str(ART / f'atlas-v49-handoff-{site.split()[0]}-{"calm" if calm == "1" else "full"}.png')); ctx.close()
    b.close()
    assert not bad, bad
print('v49 hull re-check: after each hand-off the selection bar and the live-guide card cover no site plate: passed')
