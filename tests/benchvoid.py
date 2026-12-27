"""benchvoid: regression test for Ian's two screenshots (2026-12-10):
1) With the Device tray docked left (or right), the 3D bench fills the whole remaining width with zero dark void.
2) Clicking Simulation opens the bottom dock across the full width below the 3D bench (never shoved to the top-right corner),
   and bottom-docked overlays (tool rail, guide pill) lift cleanly above the Simulation dock."""
import os, sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright

ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa'))
BARE = '''()=>{const st=(document.querySelector('.scene.full-canvas')||document.querySelector('main.builder')).getBoundingClientRect();
 const BG='.scene,.stage-fill,.rack-webgl,.network-webgl,.lab-stage,main.builder,body,html,.map-stage';
 const lum=e=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x).backgroundColor,m=c.match(/[\\d.]+/g);if(!m)continue;const [r,g,b,a]=m.map(Number);if(a===0)continue;return (0.2126*r+0.7152*g+0.0722*b)/255;}return 1;};
 let n=0,dark=0;for(let y=st.top+6;y<st.bottom-6;y+=18)for(let x=st.left+6;x<st.right-6;x+=18){n++;const e=document.elementFromPoint(x,y);if(!e||e.tagName==='CANVAS'||e.closest('svg'))continue;if(e.matches(BG)&&lum(e)<0.25)dark++;}
 return dark/n;}'''
BOX = '''s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),r:Math.round(r.right),b:Math.round(r.bottom)};}'''

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(15000)
    pg.evaluate("localStorage.removeItem('atlas.layout.v1');localStorage.removeItem('atlas.dock.open');localStorage.removeItem('atlas.dock.h')"); pg.reload(); pg.wait_for_selector('main.builder')
    L.load('NVIDIA GB300 NVL72 AI rack'); pg.wait_for_timeout(700)
    # Match Ian's layout: Device tray docked left, tool rail along bottom, 3D bench
    L.menu('View', 'Workspace', 'Dock tray left'); pg.wait_for_timeout(300)
    L.menu('View', 'Workspace', 'Tools along the bottom'); pg.wait_for_timeout(300)
    pg.get_by_label('Workspace view', exact=True).select_option('3d'); pg.wait_for_selector('.viewcube', timeout=15000); pg.wait_for_timeout(1800)

    # 1. 3D bench fills flush against the left tray with no blank dark void
    tray = pg.evaluate(BOX, '.ws-tray.ws-dock'); stage = pg.evaluate(BOX, '.scene.full-canvas > .stage-fill')
    canvas = pg.evaluate(BOX, '.rack-webgl canvas'); bare = pg.evaluate(BARE)
    pg.screenshot(path=str(ART / 'benchvoid-3d-left-tray.png'))
    assert tray and stage and canvas, (tray, stage, canvas)
    assert abs(stage['x'] - tray['r']) <= 2, ('3D stage must sit flush beside left tray', tray, stage)
    assert abs(canvas['x'] - tray['r']) <= 2 and abs(canvas['r'] - 1440) <= 2, ('3D canvas must span full remaining width', tray, canvas)
    assert bare < 0.05, ('bare dark void in 3D bench', bare, tray, stage)

    # 1b. Left-docked Device Tray: category tabs (incl. End devices) & ProTip chip sit strictly ABOVE .tray-strip with 0 overlap on device tiles, and ProTip drags cleanly
    pg.locator('.device-tray .tray-cats [role="tab"][aria-label="End devices"]').click(); pg.wait_for_timeout(200)
    tray_chk = pg.evaluate('''() => {
      const strip = document.querySelector('.device-tray .tray-strip')?.getBoundingClientRect();
      const firstTile = document.querySelector('.device-tray .dtray-tile')?.getBoundingClientRect();
      const cats = [...document.querySelectorAll('.device-tray .tray-cats button')].map(b => {
        const r = b.getBoundingClientRect();
        return { label: (b.getAttribute('aria-label') || b.textContent || '').trim(), top: Math.round(r.top), bottom: Math.round(r.bottom) };
      });
      return { stripTop: strip && Math.round(strip.top), tileTop: firstTile && Math.round(firstTile.top), cats };
    }''')
    assert tray_chk['stripTop'] is not None and tray_chk['tileTop'] is not None, tray_chk
    bad_cats = [c for c in tray_chk['cats'] if c['bottom'] > tray_chk['stripTop'] + 2 or c['bottom'] > tray_chk['tileTop'] + 1]
    assert not bad_cats, ('Device tray category tabs or Tip overlap device tiles', bad_cats, tray_chk)
    tip_btn = pg.locator('.device-tray .pro-tip-chip').first
    t0 = tip_btn.bounding_box()
    assert t0, 'ProTip chip visible in tray'
    pg.mouse.move(t0['x'] + t0['width'] / 2, t0['y'] + t0['height'] / 2)
    pg.mouse.down()
    pg.mouse.move(t0['x'] + t0['width'] / 2 + 45, t0['y'] + t0['height'] / 2 + 25, steps=6)
    pg.mouse.up()
    pg.wait_for_timeout(150)
    t1 = tip_btn.bounding_box()
    assert t1 and abs((t1['x'] - t0['x']) - 45) <= 6 and abs((t1['y'] - t0['y']) - 25) <= 6, ('ProTip drag did not move chip', t0, t1)
    tip_btn.dblclick()
    pg.wait_for_timeout(150)
    t2 = tip_btn.bounding_box()
    assert t2 and abs(t2['x'] - t0['x']) <= 3 and abs(t2['y'] - t0['y']) <= 3, ('ProTip double-click did not reset position', t0, t2)
    assert tip_btn.get_attribute('aria-expanded') == 'false', 'ProTip stays closed after double-click reset'
    # Verify ProTip popover stays inside viewport on left-docked tray
    tip_btn.click(); pg.wait_for_timeout(120)
    pop_l = pg.locator('.device-tray .pro-tip-pop').bounding_box()
    assert pop_l and pop_l['x'] >= 0 and pop_l['x'] + pop_l['width'] <= 1440, ('Left tray ProTip popover clipped', pop_l)
    tip_btn.click(); pg.wait_for_timeout(100)

    # 2. Click Simulation: bottom dock spans full width along the bottom below the 3D bench; tool rail lifts cleanly above it
    pg.get_by_role('button', name='Simulation', exact=True).last.click(); pg.wait_for_timeout(600)
    dock = pg.evaluate(BOX, '.bottom-dock'); stage2 = pg.evaluate(BOX, '.scene.full-canvas > .stage-fill')
    rail = pg.evaluate(BOX, '.ws-rail.ws-dock'); bare2 = pg.evaluate(BARE)
    pg.screenshot(path=str(ART / 'benchvoid-3d-sim-left-tray.png'))
    assert dock and stage2 and rail, (dock, stage2, rail)
    assert abs(dock['x']) <= 2 and abs(dock['r'] - 1440) <= 2 and abs(pg.evaluate(BOX, '.ws-tray.ws-dock')['b'] - dock['y']) <= 2, ('v77: the dock spans the whole window, under the tray', tray, dock)
    assert abs(dock['b'] - 900) <= 2, ('Simulation dock must sit at the bottom', dock)
    assert abs(stage2['b'] - dock['y']) <= 2 and stage2['h'] >= 250 and stage2['w'] >= 800, ('3D bench stays full-width above Simulation dock', stage2, dock)
    assert rail['b'] <= dock['y'] + 2, ('bottom tool rail must lift above Simulation dock', rail, dock)
    assert bare2 < 0.05, ('bare dark void with Simulation open', bare2)

    # 3. Dock tray right: same clean stack on the left of the tray
    L.menu('View', 'Workspace', 'Dock tray right'); pg.wait_for_timeout(500)
    trayR = pg.evaluate(BOX, '.ws-tray.ws-dock'); dockR = pg.evaluate(BOX, '.bottom-dock'); stageR = pg.evaluate(BOX, '.scene.full-canvas > .stage-fill')
    assert abs(stageR['x']) <= 2 and abs(stageR['r'] - trayR['x']) <= 2, (trayR, stageR)
    assert abs(dockR['x']) <= 2 and abs(dockR['r'] - 1440) <= 2 and abs(dockR['b'] - 900) <= 2, (trayR, dockR)
    assert not L.errors, L.errors
    b.close()
print('benchvoid: 3D bench fills flush beside left/right tray (0% void); Simulation dock spans bottom below 3D bench; tool rail clears dock: passed')
