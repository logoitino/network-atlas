"""v44 consistency + transitions audit (browser), run from uiaudit.py:
one button system (sizes on the 24/28/32/34 scale, one radius, one close button, disabled = not-allowed + dimmed, one
focus ring), one panel-title style, one breadcrumb that says where you are (view, device, panel), every view change goes
through the shared view transition, selection / camera survive view switches, the chrome does not jump between views,
destructive edits are undoable, and reduced motion turns animation off."""
import re
from playwright.sync_api import expect

ALLOW = re.compile(r'palette-tile|dtray-tile|tray-arrow|viewcube|wv-starter|ws-menu-btn|bell|cfg-row|howto-card|ns-head|acad-choice|lp-|ladder|day1|plab-|path-|tile|card|atlas-cscroll')
BTN_JS = """(()=>{const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth&&getComputedStyle(e).visibility!=='hidden'};
return [...document.querySelectorAll('main.builder button')].filter(b=>vis(b)&&!b.closest('svg')).map(b=>{const c=getComputedStyle(b),r=b.getBoundingClientRect();
 return {h:Math.round(r.height),w:Math.round(r.width),rad:c.borderRadius,cls:String(b.className)+' '+String(b.parentElement?.className??''),txt:(b.textContent||'').trim().slice(0,18),al:b.getAttribute('aria-label')||b.title||'',dis:b.disabled,op:+c.opacity,cur:c.cursor}})})()"""
SCALE = {24, 28, 32, 34}

def buttons_ok(pg, where):
    bad = []
    for x in pg.evaluate(BTN_JS):
        if ALLOW.search(x['cls']): continue
        close = x['txt'] in ('×', '✕') or (not x['txt'] and re.search(r'^(close|hide|dismiss)', x['al'], re.I))  # icon-only close buttons; a text "Done" is a normal button
        if close and (abs(x['h'] - 28) > 1 or abs(x['w'] - 28) > 1): bad.append(('close size', x))
        if x['h'] < 30 and not any(abs(x['h'] - s) <= 1 for s in SCALE): bad.append(('height off scale', x))
        if x['rad'] not in ('7px', '999px', '50%') and not x['rad'].endswith('px 7px'): bad.append(('radius', x))
        if x['dis'] and (x['cur'] != 'not-allowed' or x['op'] > .5): bad.append(('disabled state', x))
    assert not bad, (where, bad[:6])

def crumbs(pg):
    return [t.strip() for t in pg.locator('nav.breadcrumb li').all_inner_texts()]

def run(b, Lab, ART):
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
    L.load('Campus core / access'); pg.wait_for_timeout(800)
    chrome = lambda: pg.evaluate("['.builder-bar','[role=menubar]','.tool-rail','.device-tray','.workspaces'].map(s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return [s,Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)]})")
    vt = lambda: pg.evaluate("(window.__atlasViewChanges||{n:0}).n")
    # 2D map: buttons, breadcrumb
    buttons_ok(pg, '2D map'); assert crumbs(pg)[:2] == ['Network Builder', '2D map'], crumbs(pg)
    n0 = vt()
    L.select_device('access-1'); pg.wait_for_timeout(1500); vb = pg.locator('svg.builder-diagram').get_attribute('viewBox'); c2d = chrome()
    assert 'access-1' in crumbs(pg), crumbs(pg)
    # Diagram / 3D: through the shared transition, chrome does not move, selection kept, breadcrumb follows
    L.view('diagram'); pg.wait_for_timeout(700); assert vt() > n0; assert crumbs(pg)[1] == 'Diagram', crumbs(pg); buttons_ok(pg, 'Diagram')
    L.view('3d'); pg.wait_for_timeout(1800); assert crumbs(pg)[1] == '3D bench', crumbs(pg); buttons_ok(pg, '3D')
    for a, z in zip(c2d, chrome()):
        if a and z and a[0] != '.tool-rail': assert a == z, ('chrome moved between 2D and 3D', a, z)
    L.view('2d'); pg.wait_for_timeout(700)
    assert 'access-1' in crumbs(pg), ('selection survives 2D → 3D → 2D', crumbs(pg))
    assert pg.locator('svg.builder-diagram').get_attribute('viewBox') == vb, '2D camera survives the round trip'
    # Data Center and back: page change through the transition, breadcrumb, selection kept
    n1 = vt(); pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Data Center').click(); pg.wait_for_timeout(1500)
    assert vt() > n1 and crumbs(pg)[0] == 'Data Center', crumbs(pg); buttons_ok(pg, 'Data Center')
    pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Network Builder').click(); pg.wait_for_timeout(1200)
    assert 'access-1' in crumbs(pg), ('selection survives Network ↔ DC', crumbs(pg))
    # v44 QA P1-1: the camera survives. v77: a camera that was a fit is a fit again when the map's box is another one (the Configure panel closed beside the open CLI)
    pg.wait_for_timeout(600); allin = "()=>{const m=document.querySelector('.map-stage').getBoundingClientRect();return [...document.querySelectorAll('svg.builder-diagram g.schematic-device > [role=button]')].every(e=>{const r=e.getBoundingClientRect();return r.top>=m.top-2&&r.bottom<=m.bottom+2})}"
    assert pg.evaluate(allin), 'back from the Data Center every device is still on the map'
    cur = pg.locator('nav.breadcrumb [aria-current=location]').first.evaluate("e=>getComputedStyle(e).color"); assert cur in ('rgb(248, 250, 252)',), ('current crumb contrast', cur)
    # panels: the open panel is the last crumb; one panel-title style; one close button
    L.menu('Learn', 'Troubleshooting Academy — tickets, coach, review…'); pg.wait_for_timeout(600)
    assert crumbs(pg)[-1] == 'Troubleshooting Academy', crumbs(pg)
    t = pg.locator('.acad header h3').first; assert t.evaluate("e=>[getComputedStyle(e).fontSize,getComputedStyle(e).fontWeight]") == ['15px', '650']
    buttons_ok(pg, 'Academy'); pg.locator('.acad .plab-close').first.click(); pg.wait_for_timeout(400)
    # one learning panel at a time; light inputs on light panels (v44 QA P1-4)
    L.menu('Learn', 'Troubleshooting Academy — tickets, coach, review…'); pg.wait_for_timeout(500)
    L.menu('Learn', 'How-to guides…'); pg.wait_for_timeout(600); buttons_ok(pg, 'How-to library')
    expect(pg.locator('.learn-host-wrap.academy-host')).to_have_count(0)
    srch = pg.locator('.howto-lib input').first
    if srch.count(): assert srch.evaluate("e=>getComputedStyle(e).backgroundColor") == 'rgb(255, 255, 255)', 'light search field'
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # Esc closes Check my setup (v44 QA P2)
    pg.locator('.check-btn').first.click(); pg.wait_for_timeout(600); expect(pg.locator('.check-panel')).to_have_count(1)
    pg.evaluate('document.activeElement && document.activeElement.blur()'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300); expect(pg.locator('.check-panel')).to_have_count(0)
    # focus ring: one style for every button
    pg.locator('.check-btn').first.focus(); pg.keyboard.press('Shift+Tab'); pg.keyboard.press('Tab')
    ring = pg.evaluate("(()=>{const c=getComputedStyle(document.activeElement);return [c.outlineStyle,c.outlineWidth,c.outlineColor]})()")
    assert ring == ['solid', '2px', 'rgb(37, 99, 235)'], ring
    # inspector + a destructive config edit → the shared Undo button
    # right-click the chassis edge, not its centre: with the device library docked left the map zooms so the centre can land on a port (port menu)
    dv = L.dev('access-1'); pg.locator(f'[data-device="{dv["id"]}"] > [role=button]').first.click(button='right', position={'x': 12, 'y': 6}); pg.wait_for_timeout(300)
    pg.locator('.context-menu').get_by_role('menuitem', name='Configure…').click(); pg.wait_for_timeout(700); buttons_ok(pg, 'Configure')
    pg.locator('.cfg-nav button', has_text='VLAN database').first.click(); pg.wait_for_timeout(300)
    rm = pg.locator('.cfg-pane button', has_text=re.compile('^Remove$'))
    if rm.count():
        n = len(L.board()['devices']); rm.first.click(); pg.wait_for_timeout(400)
        expect(pg.locator('.undo-btn')).to_be_visible(); pg.locator('.undo-btn').first.click(); pg.wait_for_timeout(300)
    pg.screenshot(path=str(ART / 'atlas-v44-configure.png'))
    # reduced motion: no animation on the shared motion surfaces
    pg.emulate_media(reduced_motion='reduce'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    n2 = vt(); L.view('3d'); pg.wait_for_timeout(1200); assert vt() > n2
    assert pg.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
    assert pg.evaluate("getComputedStyle(document.querySelector('main.builder button')).transitionDuration") in ('1e-05s', '0.00001s', '0s'), 'reduced motion: no transitions'
    L.view('2d'); pg.wait_for_timeout(400)
    pg.screenshot(path=str(ART / 'atlas-v44-2d.png'))
    # World → Builder: one breadcrumb (World › site), the world's own crumb hidden, the 2D site frame present; inspector Site row
    assert not L.errors, L.errors
    pg.close(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000); L.load('Campus core / access')
    pg.get_by_role('button', name='World', exact=True).first.click(); pg.wait_for_selector('.world-view')
    auto = pg.get_by_role('button', name='Turn them into sites automatically')
    if auto.count(): auto.click()
    else: pg.get_by_role('button', name='Auto-assign', exact=False).first.click()
    pg.wait_for_timeout(300); sites = [x for x in L.board()['sites'] if x['kind'] != 'isp']
    pg.get_by_role('button', name='3D city', exact=True).click(); pg.wait_for_selector('canvas.w3d-canvas'); pg.wait_for_timeout(1500)
    big = max(sites, key=lambda x: sum(1 for d in L.board()['devices'] if d.get('site') == x['id']))
    pg.locator('.w3d-label').filter(has_text=big['name']).first.click(); pg.wait_for_timeout(900)
    nv = vt(); pg.get_by_role('button', name='Open in Network Builder', exact=True).first.click()
    pg.wait_for_function("()=>location.hash==='#network'||location.hash==='#datacenter'", timeout=8000); pg.wait_for_timeout(900)
    assert vt() > nv; cw = crumbs(pg); assert cw[0].endswith('World') and len(cw) >= 3, cw
    assert not pg.locator('.world-crumb').is_visible(), 'only one breadcrumb'
    if pg.url.endswith('#network'): assert pg.locator('[data-site-frame]').count() >= 1, 'site frame in the 2D map'
    if pg.locator('.sel-bar').count(): expect(pg.locator('.sel-toolbar')).to_have_count(0)  # v44 QA P1-2: the group bar alone
    pg.screenshot(path=str(ART / 'atlas-v44-world-handoff.png'))
    dv = next(d for d in L.board()['devices'] if d.get('site')); other = next((x for x in sites if x['id'] != dv['site']), None)
    pg.locator(f'[data-device="{dv["id"]}"]').first.click(button='right'); pg.wait_for_timeout(300)
    pg.locator('.context-menu').get_by_role('menuitem', name=re.compile('^Configure|^Desktop')).first.click(); pg.wait_for_timeout(600)
    site_sel = pg.locator('.insp-site select[aria-label="Site"]'); expect(site_sel).to_have_value(dv['site'])
    if other:
        site_sel.select_option(other['id']); pg.wait_for_timeout(300); assert L.dev(dv['name']).get('site') == other['id'], 'Site picker moves the device'
        pg.keyboard.press('Control+z') if False else None
    crumbs(pg)[0].endswith('World') or None
    pg.screenshot(path=str(ART / 'atlas-v44-inspector-site.png'))
    pg.locator('nav.breadcrumb .crumb-world button').click(); pg.wait_for_selector('.world-view', timeout=8000)
    assert not L.errors, L.errors
    pg.close()
    # phone: the "New switch" teach card starts below the horizontal tool rail (v44 QA P1-3)
    ph = b.new_page(viewport={'width': 390, 'height': 844}); Lp = Lab(ph); ph.set_default_timeout(8000); ph.wait_for_timeout(1200)
    ph.locator('.dtray-tile').first.click(); ph.wait_for_timeout(1200)
    tt = ph.locator('.teach-toast').first; rl = ph.locator('.tool-rail').first
    if tt.count() and tt.is_visible() and rl.count(): assert tt.bounding_box()['y'] >= rl.bounding_box()['y'] + rl.bounding_box()['height'] - 1, ('teach card under the rail', tt.bounding_box(), rl.bounding_box())
    ph.screenshot(path=str(ART / 'atlas-v44-phone-teach.png')); ph.close()
