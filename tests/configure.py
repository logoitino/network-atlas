"""v50 Configure & menus in every view (browser):
- the right-click menu opens AT the pointer (top-left on the click point) and flips to stay inside the window near an edge;
- an explicit Configure (menu, palette) always brings the Configure panel up even after it was minimized; a plain click keeps it minimized;
- the panel's sticky header names the selected device (name, model) and follows the selection;
- 2D map, Diagram, 3D bench, Data Center racks and the 3D city: right-click a device → Configure opens the panel for it, Open CLI opens the CLI;
- the selection survives 2D → Diagram → 3D bench."""
import json, os, re, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, ROOT, URL
from playwright.sync_api import sync_playwright, expect
ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas/qa/v50')); ART.mkdir(parents=True, exist_ok=True)
def menu_at(pg, x, y):
    pg.mouse.click(x, y, button='right'); pg.wait_for_timeout(350)
    m = pg.locator('.context-menu'); expect(m).to_be_visible()
    # the laid-out box (the pop-in animation scales the on-screen one for a moment)
    r = m.evaluate("e=>({x:parseFloat(e.style.left),y:parseFloat(e.style.top),width:e.offsetWidth,height:e.offsetHeight})"); return m, r
def configure_from_menu(pg, name, x, y, tag, where=None, opened=False):
    m = pg.locator('.context-menu') if opened else menu_at(pg, x, y)[0]
    m.get_by_role('menuitem', name=re.compile(r'^Configure…')).first.click(); pg.wait_for_timeout(600)
    hd = pg.locator('.dock-inspector .di-head'); expect(hd).to_be_visible(); expect(hd).to_contain_text(name)
    pg.screenshot(path=str(ART / f'atlas-v50-configure-{tag}.png'))
    if opened:  # a 3D canvas reframes when the panel opens: open the CLI from the panel itself
        pg.locator('.dock-inspector [role=tab]').filter(has_text=re.compile('^CLI')).first.click(); pg.wait_for_timeout(600)
    else:
        if where: x, y = where()  # the panel opened: the map may have moved
        m2, _ = menu_at(pg, x, y); assert name in m2.inner_text(), (tag, m2.inner_text()[:80])
        m2.get_by_role('menuitem', name='Open CLI').first.click(); pg.wait_for_timeout(600)
    expect(pg.get_by_role('region', name=re.compile('Device CLI'))).to_be_visible()
    expect(pg.locator('.cd-tab.on')).to_contain_text(name)
with sync_playwright() as p:
    b = launch(p); pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(12000)
    L.load('Campus core / access'); pg.wait_for_timeout(800)
    def dev(n, i=None):  # a box whose centre-right point is really on the device (not under a toolbar or card, not a port)
        i = i or L.dev(n)['id']; return pg.evaluate('''id=>{const g=document.querySelector(`g.schematic-device[data-device="${id}"]`);const b=g.getBoundingClientRect();
          for(const fy of [.6,.75,.5,.4,.85])for(const fx of [.8,.65,.5,.35,.2]){const x=b.x+b.width*fx,y=b.y+b.height*fy,e=document.elementFromPoint(x,y);if(e&&g.contains(e)&&!e.closest('[data-port]'))return {x:x-b.width*.8,y:y-b.height*.5,width:b.width,height:b.height};}
          return {x:b.x,y:b.y,width:b.width,height:b.height}}''', i)
    # 1. the menu opens at the pointer
    bb = dev('access-1'); x, y = bb['x'] + bb['width'] * .8, bb['y'] + bb['height'] * .5
    _, r = menu_at(pg, x, y)
    corner = lambda r, x, y: min(abs(cx - x) for cx in (r['x'], r['x'] + r['width'])) <= 3 and min(abs(cy - y) for cy in (r['y'], r['y'] + r['height'])) <= 3
    assert corner(r, x, y), ('a corner of the menu is on the pointer', x, y, r)
    if y + r['height'] <= 892: assert abs(r['x'] - x) <= 3 and abs(r['y'] - y) <= 3, ('room below: it opens down-right of the pointer', x, y, r)
    pg.keyboard.press('Escape')
    # near the bottom-right corner it flips: its right / bottom edge on the click point, and stays inside the window
    x2, y2 = pg.evaluate('''()=>{const sv=document.querySelector('svg.builder-diagram'),r=sv.getBoundingClientRect();for(let dy=12;dy<200;dy+=8)for(let dx=12;dx<300;dx+=8){const x=r.right-dx,y=r.bottom-dy,e=document.elementFromPoint(x,y);if(e&&(e===sv||e.getAttribute('data-bg')==='1'))return [x,y];}return [r.right-20,r.bottom-20]}''')
    _, r2 = menu_at(pg, x2, y2)
    assert r2['x'] + r2['width'] <= 1440 and r2['y'] + r2['height'] <= 900 and r2['x'] >= 0 and r2['y'] >= 0, r2
    assert abs(r2['x'] + r2['width'] - x2) <= 3 and abs(r2['y'] + r2['height'] - y2) <= 3, ('flipped at the pointer', r2)
    pg.screenshot(path=str(ART / 'atlas-v50-menu-edge.png')); pg.keyboard.press('Escape')
    # 2. the header names the device and follows the selection
    L.select_device('access-1'); pg.wait_for_timeout(500); hd = pg.locator('.dock-inspector .di-head')
    expect(hd).to_contain_text('access-1'); expect(hd).to_contain_text(re.compile(r'Catalyst|C9[0-9]{3}'))
    L.select_device('core-1'); pg.wait_for_timeout(500); expect(hd).to_contain_text('core-1'); assert 'access-1' not in hd.inner_text()
    pg.screenshot(path=str(ART / 'atlas-v50-header.png'))
    # 3. minimized stays minimized on a plain click, but Configure brings it up
    ins = pg.locator('.ws-panel.ws-inspector'); coll = pg.get_by_role('button', name=re.compile('^Collapse configure'))
    if coll.count():
        coll.first.click(); pg.wait_for_timeout(300); expect(ins).to_have_class(re.compile('ws-collapsed'))
        q = dev('access-1'); pg.mouse.click(q['x'] + q['width'] * .8, q['y'] + q['height'] * .5); pg.wait_for_timeout(500)  # a plain click on the chassis
        if ins.count(): expect(ins).to_have_class(re.compile('ws-collapsed'))  # a passive selection keeps the learner's minimize
        bb = dev('access-1'); configure_from_menu(pg, 'access-1', bb['x'] + bb['width'] * .8, bb['y'] + bb['height'] * .5, '2d', where=lambda: (lambda q: (q['x'] + q['width'] * .8, q['y'] + q['height'] * .5))(dev('access-1')))
        expect(ins).not_to_have_class(re.compile('ws-collapsed'))
        # palette "Configure · core-1" after minimizing again
        pg.get_by_role('button', name=re.compile('^Collapse configure')).first.click(); pg.wait_for_timeout(200)
        pg.keyboard.press('Control+k'); pal = pg.get_by_role('dialog', name='Command palette'); pal.locator('input').fill('Configure · core-1'); pg.wait_for_timeout(400)
        pal.get_by_role('option').filter(has_text='Configure · core-1').first.click(); pg.wait_for_timeout(500)
        expect(ins).not_to_have_class(re.compile('ws-collapsed')); expect(hd).to_contain_text('core-1')
    else:
        bb = dev('access-1'); configure_from_menu(pg, 'access-1', bb['x'] + bb['width'] * .8, bb['y'] + bb['height'] * .5, '2d', where=lambda: (lambda q: (q['x'] + q['width'] * .8, q['y'] + q['height'] * .5))(dev('access-1')))
    # 4. the selection survives 2D → Diagram → 3D bench
    L.select_device('access-2'); pg.wait_for_timeout(400)
    L.view('diagram'); pg.wait_for_timeout(1200); expect(pg.locator('.dock-inspector .di-head')).to_contain_text('access-2')
    # Diagram: right-click a device
    dg = pg.locator(f'svg.diagram-svg [data-dev="{L.dev("core-1")["id"]}"]').first; db = dg.bounding_box()
    configure_from_menu(pg, 'core-1', db['x'] + db['width'] / 2, db['y'] + db['height'] / 2, 'diagram', where=lambda: (lambda q: (q['x'] + q['width'] / 2, q['y'] + q['height'] / 2))(dg.bounding_box()))
    L.view('3d'); pg.wait_for_timeout(2500); expect(pg.locator('.dock-inspector .di-head')).to_contain_text('core-1')
    # 3D bench: right-click a device (the hovered one)
    cv = pg.locator('main.builder canvas').last.bounding_box(); hit = None
    for fy in (.35, .45, .55, .65, .25, .4, .5, .6, .75):
        for fx in (.2, .35, .5, .65, .8, .28, .42, .58, .72):
            x, y = cv['x'] + cv['width'] * fx, cv['y'] + cv['height'] * fy; pg.mouse.move(x, y); pg.wait_for_timeout(120)
            pg.mouse.click(x, y, button='right'); pg.wait_for_timeout(250)
            t = pg.locator('.context-menu .cm-title')
            if t.count() and pg.locator('.context-menu > ul.menu-list > li > [role=menuitem]').filter(has_text=re.compile(r'^Configure…')).count(): hit = (t.inner_text(), x, y); break
            if t.count() or pg.get_by_role('button', name='Unplug A').count(): pg.keyboard.press('Escape'); pg.wait_for_timeout(100)  # a cable's card would cover the devices behind it
        if hit: break
    assert hit, 'a device under the pointer in 3D'
    configure_from_menu(pg, hit[0], hit[1], hit[2], '3d-bench', opened=True)
    # Data Center (rack elevation)
    pg.goto(URL + '#datacenter'); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(1500)
    net = {d['id']: d['name'] for d in L.board()['devices'] if d['kind'] in ('switch', 'router', 'l3switch', 'firewall', 'server')}
    g = next(x for x in pg.locator('g.schematic-device').all() if x.get_attribute('data-device') in net and x.is_visible()); nm = g.get_attribute('data-device'); name = net[nm]; gb = g.bounding_box()
    gb = dev(None, nm); configure_from_menu(pg, name, gb['x'] + gb['width'] * .8, gb['y'] + gb['height'] * .5, 'dc', where=lambda: (lambda q: (q['x'] + q['width'] * .8, q['y'] + q['height'] * .5))(dev(None, nm)))
    # v51: the Data Center floor plan and 3D racks have no Configure panel of their own: the selection shows the shared device header with its actions
    for v in ('floor', '3d'):
        L.view(v); pg.wait_for_timeout(1500)
        if pg.get_by_role('button', name='Close inspector').count(): pg.get_by_role('button', name='Close inspector').first.click(); pg.wait_for_timeout(300)
        fl = pg.locator('.di-float, #builder-workflow .di-flow').first; expect(fl).to_be_visible(); expect(fl).to_contain_text(name)  # a card, or the panel's first section when the panel is open
        pg.screenshot(path=str(ART / f'atlas-v51-dc-{v}-header.png'))
    fl.get_by_role('button', name='Configure', exact=True).click(); pg.wait_for_timeout(600)
    expect(pg.locator('.dock-inspector .di-head')).to_contain_text(name); expect(pg.locator('.di-float, #builder-workflow .di-flow')).to_have_count(0)
    L.view('2d'); pg.wait_for_timeout(600)
    # the 3D city: zoom into the busiest building until its device pins show, right-click one
    pg.goto(URL + '#network'); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(600)
    pg.get_by_role('button', name='World', exact=True).first.click(); pg.wait_for_selector('.world-view')
    auto = pg.get_by_role('button', name='Turn them into sites automatically')
    if auto.count(): auto.click()
    pg.wait_for_timeout(300)
    sites = [x for x in L.board()['sites'] if x['kind'] != 'isp']
    site = max(sites, key=lambda x: sum(1 for d in L.board()['devices'] if d.get('site') == x['id']))
    pg.get_by_role('button', name='3D city', exact=True).click(); pg.wait_for_selector('canvas.w3d-canvas'); pg.wait_for_timeout(1500)
    lb = pg.locator('.w3d-label').filter(has_text=site['name']).first.bounding_box(); x, y = lb['x'] + lb['width'] / 2, lb['y'] + lb['height'] + 30
    for _ in range(40):
        pg.mouse.move(x, y); pg.mouse.wheel(0, -240); pg.wait_for_timeout(140)
        z = pg.evaluate('()=>window.__worldZoom')
        if z['level'] == 'building' and z['site'] == site['id']: break
        q = pg.locator('.w3d-label').filter(has_text=site['name']).first.bounding_box()
        if q: x, y = q['x'] + q['width'] / 2, min(860, q['y'] + q['height'] + 60)
    pg.wait_for_timeout(900)
    pins = pg.locator('.w3d-pin:visible'); assert pins.count() >= 1, 'device pins inside the building'
    pin = pins.first; pb = pin.bounding_box(); pn = pin.inner_text().strip(); pin.hover(); pg.wait_for_timeout(250)
    configure_from_menu(pg, pn, pb['x'] + pb['width'] / 2, pb['y'] + pb['height'] / 2, 'city', where=lambda: (lambda q: (pin.hover(), pg.wait_for_timeout(200), (q['x'] + q['width'] / 2, q['y'] + q['height'] / 2))[2])(pin.bounding_box()))
    assert not L.errors, L.errors
    b.close()
print('v50 configure: menu at the pointer (+ edge flip), Configure after minimize, sticky device header following the selection, right-click → Configure / CLI in 2D, Diagram, 3D bench, Data Center and the city, selection kept across views: passed')
