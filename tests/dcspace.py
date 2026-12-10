"""v51 "use space wisely" (browser): in the Data Center floor plan, 3D racks and rack elevation at 1280/1440/1840 wide —
no region larger than 10 % of the workspace is bare dark canvas (empty board and a lab); the selected device's header sits in the
right panel's flow (never over the workflow tabs) and, without a panel, as a compact card clear of the stage's own UI."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright, expect
ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas/qa')) / 'v51'; ART.mkdir(parents=True, exist_ok=True)
BARE = '''()=>{const st=(document.querySelector('.scene.full-canvas')||document.querySelector('main.builder')).getBoundingClientRect();
 const BG='.scene,.stage-fill,.rack-webgl,.lab-stage,main.builder,body,html,.dc-floor-host,.dc-root,.dc-setup-wrap,.map-stage';
 const lum=e=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x).backgroundColor,m=c.match(/[\\d.]+/g);if(!m)continue;const [r,g,b,a]=m.map(Number);if(a===0)continue;return (0.2126*r+0.7152*g+0.0722*b)/255;}return 1;};
 let n=0,dark=0;for(let y=st.top+6;y<st.bottom-6;y+=18)for(let x=st.left+6;x<st.right-6;x+=18){n++;const e=document.elementFromPoint(x,y);if(!e||e.tagName==='CANVAS'||e.closest('svg'))continue;if(e.matches(BG)&&lum(e)<0.25)dark++;}
 return dark/n;}'''
COVERS = '''()=>{const el=document.querySelector('.di-float');if(!el)return [];const r=el.getBoundingClientRect();el.style.pointerEvents='none';
 const MEAN='button,a[href],input,select,textarea,summary,[role=button],[role=tab],[data-device],[data-slot],[data-port],.dc-cab,.dc-setup,.dc-setup-sheet,.teach-toast,.live-guide';
 const out=new Set();for(let x=r.left+2;x<r.right;x+=8)for(let y=r.top+2;y<r.bottom;y+=8){for(const e of document.elementsFromPoint(x,y)){if(el.contains(e))continue;const m=e.closest(MEAN);if(m)out.add((m.getAttribute('aria-label')||m.textContent||m.className.baseVal||m.className||'').toString().trim().slice(0,30));break;}}
 el.style.pointerEvents='';return [...out];}'''
# 3D: the view cube mounts on its own state once it finds the camera rig, the Build steps then drop below it (has-viewcube) and
# the card re-places 500 ms after that class flip — so wait for the cube, then for the card's box to hold still for 600 ms (cap 5 s)
SETTLE = '''()=>new Promise(res=>{const t0=performance.now();let last=null,since=t0;const tick=()=>{const e=document.querySelector('.di-float'),r=e&&e.getBoundingClientRect();
 const k=r?[r.left,r.top,r.width,r.height].map(Math.round).join(','):'';const now=performance.now();if(k!==last){last=k;since=now;}
 if(now-since>=600||now-t0>=5000)return res({stable:now-since>=600,ms:Math.round(now-t0)});setTimeout(tick,50);};tick();})'''
DIAG = '''()=>{const box=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)};};
 return {labStage:(document.querySelector('.lab-stage')||{}).className||null,stepper:box('nav.dock-stepper'),card:box('.di-float')};}'''
def settle_3d(pg):
    pg.wait_for_selector('.viewcube'); return pg.evaluate(SETTLE)
def inter(a, b): return a and b and a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']
with sync_playwright() as p:
    b = launch(p)
    for w in (1280, 1440, 1840):
        for lab in (None, 'Campus core / access'):
            pg = b.new_page(viewport={'width': w, 'height': 900}); L = Lab(pg); pg.set_default_timeout(12000)
            if lab: L.load(lab); pg.wait_for_timeout(700); L.select_device('core-1')
            else: pg.goto(URL + '#network'); pg.evaluate('localStorage.clear()'); pg.goto(URL + '#network'); pg.wait_for_timeout(600)
            pg.goto(URL + '#datacenter'); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(1000)
            for v in ('floor', '3d', '2d'):
                pg.get_by_label('Workspace view', exact=True).select_option(v); pg.wait_for_timeout(2800)
                settled = settle_3d(pg) if lab and v == '3d' else None
                tag = f"{'lab' if lab else 'empty'}-{v}-{w}"; frac = pg.evaluate(BARE); pg.screenshot(path=str(ART / f'atlas-v51-space-{tag}.png'))
                assert frac < 0.10, (tag, f'{frac:.0%} of the workspace is bare dark canvas')
                if lab:  # the compact card avoids the stage's own UI
                    fl = pg.locator('.di-float'); expect(fl).to_be_visible(); expect(fl).to_contain_text('core-1'); fb = fl.bounding_box()
                    cov = pg.evaluate(COVERS); assert not cov, (tag, 'the device card (or pill) covers', cov, pg.evaluate(DIAG), settled)  # v51 QA P1-1: nothing you can use or read
                    for sel in ('nav.dock-stepper', '.tool-rail', 'nav.workflow-tabs', '.pro-tip-chip'):
                        for o in pg.locator(sel).all():
                            if o.is_visible(): assert not inter(fb, o.bounding_box()), (tag, 'the device card covers', sel, pg.evaluate(DIAG), settled)
            if lab:  # with the right panel open the header is its first section, above the workflow tabs
                pg.get_by_label('Workspace view', exact=True).select_option('floor'); pg.wait_for_timeout(800)
                pg.get_by_role('button', name='Show tools').click(); pg.wait_for_timeout(900)
                expect(pg.locator('.di-float')).to_have_count(0); fl = pg.locator('#builder-workflow .di-flow'); expect(fl).to_be_visible(); expect(fl).to_contain_text('core-1')
                fb, tb = fl.bounding_box(), pg.locator('#builder-workflow nav.workflow-tabs').bounding_box()
                assert not inter(fb, tb) and fb['y'] + fb['height'] <= tb['y'] + 1, ('header in flow above the tabs', fb, tb)
                # the panel's sections use its height: collapsibles open while they fit, so little is left bare below the last one
                gap = pg.evaluate('''()=>{const f=document.querySelector('#builder-workflow .workflow-form');let sc=f;while(sc&&!['auto','scroll'].includes(getComputedStyle(sc).overflowY))sc=sc.parentElement;sc=sc||f;
                  const r=sc.getBoundingClientRect(),kids=[...f.children].filter(e=>e.getBoundingClientRect().height>0),last=kids[kids.length-1].getBoundingClientRect();return sc.scrollHeight>sc.clientHeight+1?0:(r.bottom-last.bottom)/r.height;}''')
                assert gap < 0.25, ('the right panel is mostly empty below its sections', gap)
                pg.screenshot(path=str(ART / f'atlas-v51-space-panel-{w}.png'))
            pg.close()
    # v51 QA P1-1 repro: Campus core → click access-1 → Data Center (floor plan, rack elevation) at 1280 / 1440
    for w in (1280, 1440):
        pg = b.new_page(viewport={'width': w, 'height': 900}); L = Lab(pg); pg.set_default_timeout(12000)
        L.load('Campus core / access'); pg.wait_for_timeout(700); L.select_device('access-1')
        pg.goto(URL + '#datacenter'); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(1000)
        for v in ('floor', '2d', '3d'):
            pg.get_by_label('Workspace view', exact=True).select_option(v); pg.wait_for_timeout(2800)
            settled = settle_3d(pg) if v == '3d' and pg.locator('.di-float').count() else None
            if pg.locator('.di-float').count():
                cov = pg.evaluate(COVERS); pg.screenshot(path=str(ART / f'atlas-v51qa-card-{v}-{w}.png')); assert not cov, (w, v, 'covers', cov, pg.evaluate(DIAG), settled)
        # P1-3: More tools is open (or closed) from the first paint — never a closed→open flash
        pg.get_by_label('Workspace view', exact=True).select_option('2d'); pg.wait_for_timeout(500)
        if pg.get_by_role('button', name='Close inspector').count(): pg.get_by_role('button', name='Close inspector').first.click(); pg.wait_for_timeout(300)
        seq = pg.evaluate('''()=>new Promise(res=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Show tools');const out=[];b.click();
          let n=0;const tick=()=>{const d=document.querySelector('details.workflow-more');out.push(d?(d.open?1:0):-1);if(++n<40)requestAnimationFrame(tick);else res(out);};requestAnimationFrame(tick);})''')
        seen = [x for x in seq if x != -1]; assert seen and len(set(seen)) == 1, ('More tools flips after the first paint', seq)
        pg.close()
    # P1-2: the teaching toast is never under the Mission guide
    for w in (1280, 1440):
        pg = b.new_page(viewport={'width': w, 'height': 900}); L = Lab(pg); pg.set_default_timeout(12000)
        # QA's path: a lab (its links come up → an L1 "Cable connected" card), World and back, then the mission
        L.load('Campus core / access'); pg.wait_for_timeout(1500); ws = pg.get_by_role('navigation', name='Lab workspaces')
        ws.get_by_role('button', name='World').click(); pg.wait_for_timeout(1500); ws.get_by_role('button', name='Network Builder').click(); pg.wait_for_timeout(800)
        L.menu('Learn', 'Build a complete network… (Guided / Hints / Solo)'); pg.wait_for_timeout(3000)
        assert pg.locator('.teach-toast').count(), 'the repro shows a teaching card'
        for t in pg.locator('.teach-toast').all():
            if not t.is_visible(): continue
            bb = t.bounding_box(); pts = [(bb['x'] + bb['width'] * fx, bb['y'] + bb['height'] * fy) for fx in (.1, .5, .9) for fy in (.2, .8)]
            under = pg.evaluate('pts=>pts.filter(([x,y])=>{const e=document.elementFromPoint(x,y);return e&&e.closest(".mission-host")&&!e.closest(".teach-toast")}).length', pts)
            pg.screenshot(path=str(ART / f'atlas-v51qa-toast-{w}.png')); assert under == 0, (w, 'teach toast under the Mission guide', under)
        pg.close()
    b.close()
print('v51 space: DC floor / 3D racks / rack elevation at 1280, 1440, 1840 (empty + lab) have no bare dark void (<10 %); the device header is in the panel above the workflow tabs, or a card clear of the stage UI: passed')
