"""v77.2: Fit shows every device of every lab (body and name on the map, nothing under the tool rail); one Undo goes back to the board before a lab
was loaded, and the map is fitted to it; on a phone the guide card opened from its pill stands above the device's toolbar, and the CLI sheet has the
device's card, its tabs and Done, a real terminal and the command line in reach.
Run from Terminal after packaging: scripts/run-browser-suite.sh fit cli-dock selecttools zoom
"""
import json
from playwright.sync_api import sync_playwright
from _legacy import launch, Lab

OFF = """()=>{const m=document.querySelector('.map-stage').getBoundingClientRect(),rail=document.querySelector('.tool-rail').getBoundingClientRect(),o=[];
 for(const e of document.querySelectorAll('svg.builder-diagram [data-device] > [role=button]')){if(!/^Select /.test(e.getAttribute('aria-label')||''))continue;const r=e.getBoundingClientRect(),n=e.getAttribute('aria-label').slice(7);
  if(r.top<m.top-2||r.bottom>m.bottom+2||r.left<m.left-2||r.right>m.right+2)o.push([n,[m.top-r.top,r.bottom-m.bottom,m.left-r.left,r.right-m.right].map(Math.round)]);
  else if(rail.height>rail.width&&r.left<rail.right-2&&r.right>rail.left&&r.top<rail.bottom&&r.bottom>rail.top)o.push([n,'under the tool rail']);}return o}"""


def still(pg, ms=20000):
    """the map stands still: four equal reads, once it has left its starting view (on a busy machine the opening fit begins seconds late)"""
    pg.wait_for_function("""()=>{const s=document.querySelector('svg.builder-diagram'),k=s?s.getAttribute('viewBox')+s.clientWidth+s.clientHeight+s.classList.contains('cam-live')+s.querySelectorAll('[data-device]').length:'';
      window.__n=window.__k===k&&s&&!s.classList.contains('cam-live')&&(s.getAttribute('viewBox')!=='0 0 1120 520'||!s.querySelector('[data-device]'))?(window.__n||0)+1:0;window.__k=k;return window.__n>=4}""", polling=150, timeout=ms)


with sync_playwright() as p:
    b = launch(p)
    # A) every lab, on the view it opens with and after Fit
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); Lab(pg)
    pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Labs', exact=True).click(); pg.locator('.menu-list').last.get_by_role('menuitem', name='Load lab', exact=True).click(); pg.wait_for_timeout(400)
    labs = [x.split('\n')[0] for x in pg.locator('.menu-list').last.locator('[role=menuitem]').all_inner_texts()]; pg.close(); assert len(labs) >= 20, labs
    bad = []
    for n, lab in enumerate(labs):
        w, h = ((1440, 900), (1280, 720))[n % 2]
        c = b.new_context(viewport={'width': w, 'height': h}); pg = c.new_page(); L = Lab(pg); L.load(lab); pg.wait_for_timeout(900); still(pg)
        first = pg.evaluate(OFF); pg.keyboard.press('Alt+0'); pg.wait_for_timeout(500); still(pg); fit = pg.evaluate(OFF)
        if first or fit or L.errors: bad.append((lab, w, 'opens', first[:3], 'fit', fit[:3], L.errors))
        c.close()
    assert not bad, bad

    # B) one Undo goes back to the lab before, whole; Redo to the newer one, whole
    for a, z in (('Inter-VLAN routing', 'Campus core / access'), ('Dual ISP · HSRP · EtherChannel campus', 'Inter-VLAN routing')):
        c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); L = Lab(pg)
        ids = lambda: sorted(d['name'] for d in L.board()['devices'])
        L.load(a); pg.wait_for_timeout(900); still(pg); A = ids(); L.load(z); pg.wait_for_timeout(900); still(pg); Z = ids(); assert A != Z
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(700); still(pg); assert ids() == A and not pg.evaluate(OFF), (a, z, ids(), pg.evaluate(OFF))
        pg.keyboard.press('Control+y'); pg.wait_for_timeout(700); still(pg); assert ids() == Z and not pg.evaluate(OFF), (a, z, ids(), pg.evaluate(OFF))
        # an ordinary step undone leaves the learner's camera alone, even when it was the whole board
        if z.startswith('Campus'):
            vb = lambda: pg.locator('svg.builder-diagram').get_attribute('viewBox')
            pg.mouse.move(800, 420)
            for _ in range(3): pg.mouse.wheel(0, -200); pg.wait_for_timeout(60)
            pg.wait_for_timeout(800); still(pg); v = vb(); pg.keyboard.press('Control+a'); pg.wait_for_timeout(300); pg.keyboard.press('Delete'); pg.wait_for_timeout(700); assert len(L.board()['devices']) == 0 and vb() == v
            pg.keyboard.press('Control+z'); pg.wait_for_timeout(900); still(pg); assert ids() == Z and vb() == v, ('the zoom is kept', v, vb())
        c.close()

    # ordinary steps that touch most of the gear, undone and redone after a zoom: a group move and a tidy
    c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(900); still(pg)
    vb = lambda: pg.locator('svg.builder-diagram').get_attribute('viewBox'); pos = lambda: [(d['x'], d['y']) for d in L.board()['devices']]
    face = lambda n: pg.get_by_role('button', name=f'Select {n}', exact=True).locator('.faceplate, .far-face').first.bounding_box()
    def zoomed():
        pg.mouse.move(820, 400)
        for _ in range(2): pg.mouse.wheel(0, -200); pg.wait_for_timeout(60)
        pg.wait_for_timeout(800); still(pg); return vb()
    def until(want):  # a move glides and is saved when it lands: up to 1.6 s on a busy machine
        for _ in range(50):
            if pos() == want: return
            pg.wait_for_timeout(100)
    def undone(what, before, after):
        v = zoomed(); pg.keyboard.press('Control+z'); until(before); pg.wait_for_timeout(500); still(pg); assert pos() == before and vb() == v, (what, 'undo', vb(), v)
        pg.keyboard.press('Control+y'); until(after); pg.wait_for_timeout(500); still(pg); assert pos() == after and vb() == v, (what, 'redo', vb(), v)
    p0 = pos(); pg.keyboard.press('Control+a')
    # the selection bar slides in over the top of the map: wait until it stands still, then press a device well below it
    pg.wait_for_function("()=>{const e=document.querySelector('.sel-bar');if(!e)return false;const r=e.getBoundingClientRect(),k=[r.left,r.top,r.width,r.height].join();window.__bn=window.__bk===k?(window.__bn||0)+1:0;window.__bk=k;return window.__bn>=4}", polling=100, timeout=10000)
    r = face('pc-1f-01'); pg.mouse.move(r['x'] + 3, r['y'] + r['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(200); pg.mouse.move(r['x'] + 63, r['y'] + r['height'] / 2 + 40, steps=8); pg.mouse.up(); pg.wait_for_timeout(900)
    p1 = pos(); assert sum(x != y for x, y in zip(p0, p1)) >= 7, (p0, p1); pg.keyboard.press('Escape'); undone('group move', p0, p1)
    pg.keyboard.press('Alt+0'); pg.wait_for_timeout(700); still(pg); r = face('pc-1f-01'); pg.mouse.move(r['x'] + 3, r['y'] + r['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(200); pg.mouse.move(r['x'] + 3, r['y'] + 150, steps=8); pg.mouse.up(); pg.wait_for_timeout(900)
    p2 = pos(); pg.keyboard.press('Control+k'); pg.wait_for_timeout(400); pg.keyboard.type('Tidy layout'); pg.wait_for_timeout(500); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500); still(pg); p3 = pos(); assert p3 != p2, 'the tidy moved something'; undone('tidy', p2, p3)
    # New workspace, undone: the lab is back whole
    n = len(p3); L.menu('File', 'New workspace'); pg.wait_for_timeout(600)
    for k in ('Start new', 'New workspace', 'Clear', 'Start fresh'):
        q = pg.get_by_role('dialog').get_by_role('button', name=k)
        if q.count(): q.first.click(); break
    pg.wait_for_timeout(900); assert not L.board()['devices']; pg.keyboard.press('Control+z'); pg.wait_for_timeout(900); still(pg); assert len(L.board()['devices']) == n and not pg.evaluate(OFF), pg.evaluate(OFF); assert not L.errors, L.errors; c.close()

    # a move undone on a board of one device: its gear is all there, so the camera stays
    c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(900); still(pg); one = L.board(); c.close()
    one['devices'] = [d for d in one['devices'] if d['name'] == 'core-1']; one['cables'] = []
    c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); pg.add_init_script("if(!sessionStorage.s){sessionStorage.s=1;localStorage.setItem('network-atlas-builder-v1'," + json.dumps(json.dumps(one)) + ")}"); L = Lab(pg); pg.wait_for_timeout(1500); still(pg)
    vb = lambda: pg.locator('svg.builder-diagram').get_attribute('viewBox'); at = lambda: (lambda d: (d['x'], d['y']))(L.board()['devices'][0])
    r = pg.get_by_role('button', name='Select core-1', exact=True).locator('.faceplate, .far-face').first.bounding_box(); pg.mouse.move(r['x'] + 60, r['y'] + 60)
    for _ in range(2): pg.mouse.wheel(0, 200); pg.wait_for_timeout(60)
    pg.wait_for_timeout(800); still(pg); v, p0 = vb(), at(); r = pg.get_by_role('button', name='Select core-1', exact=True).locator('.faceplate, .far-face').first.bounding_box()
    pg.mouse.move(r['x'] + 3, r['y'] + r['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(200); pg.mouse.move(r['x'] + 83, r['y'] + r['height'] / 2 + 60, steps=8); pg.mouse.up(); pg.wait_for_timeout(900); assert at() != p0
    v1 = vb(); pg.keyboard.press('Control+z'); pg.wait_for_timeout(1200); still(pg); assert at() == p0 and vb() == v1, ('a move undone', at(), p0, vb(), v1); c.close()

    # the first device on an empty map, dropped in the middle or near an edge, undone and redone: the camera stays where it was
    vb = lambda: pg.locator('svg.builder-diagram').get_attribute('viewBox')
    def drop(fx, fy):
        t = pg.get_by_role('button', name='Add Catalyst C9300-48P', exact=True).first.bounding_box(); m = pg.locator('.map-stage').bounding_box()
        pg.mouse.move(t['x'] + t['width'] / 2, t['y'] + 20); pg.mouse.down(); pg.wait_for_timeout(150); pg.mouse.move(m['x'] + m['width'] * fx, m['y'] + m['height'] * fy, steps=12); pg.wait_for_timeout(200); pg.mouse.up(); pg.wait_for_timeout(1000)
        assert len(L.board()['devices']) == 1, ('one device placed', fx, fy)
    for fx, fy in ((.5, .5), (.06, .55), (.96, .4), (.5, .06)):
        c = b.new_context(viewport={'width': 1280, 'height': 720}); pg = c.new_page(); L = Lab(pg); pg.wait_for_timeout(1000); drop(fx, fy); v = vb()
        pg.keyboard.press('Escape'); pg.keyboard.press('Control+z'); pg.wait_for_timeout(900); assert not L.board()['devices'] and vb() == v, ('undo', fx, fy, vb(), v)
        pg.keyboard.press('Control+y'); pg.wait_for_timeout(1200); assert len(L.board()['devices']) == 1 and vb() == v, ('redo keeps the camera', fx, fy, vb(), v)
        # New workspace, undone: that device is back whole, not under the tool rail or cut at the edge
        pg.keyboard.press('Alt+0'); pg.wait_for_timeout(900); assert not pg.evaluate(OFF), (fx, fy, pg.evaluate(OFF)); L.menu('File', 'New workspace'); pg.wait_for_timeout(900); assert not L.board()['devices']
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(1200); assert len(L.board()['devices']) == 1 and not pg.evaluate(OFF), ('New workspace undone', fx, fy, vb(), pg.evaluate(OFF)); assert not L.errors, L.errors; c.close()

    # delete everything, then New workspace (or another lab), then Undo twice: the first lab comes back whole; and Restore previous workspace fits too
    c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(900); still(pg); n_cam = len(L.board()['devices'])
    pg.keyboard.press('Control+a'); pg.wait_for_timeout(300); pg.keyboard.press('Delete'); pg.wait_for_timeout(600); assert not L.board()['devices']
    L.menu('File', 'New workspace'); pg.wait_for_timeout(700); assert not L.board()['devices']
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(600); assert not L.board()['devices']
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(900); still(pg); assert len(L.board()['devices']) == n_cam and not pg.evaluate(OFF), ('delete all -> New workspace -> Undo x2', vb(), pg.evaluate(OFF))
    # delete everything, load another lab, then Undo twice: Campus core comes back whole (not in the second lab's camera)
    pg.keyboard.press('Control+a'); pg.wait_for_timeout(300); pg.keyboard.press('Delete'); pg.wait_for_timeout(600); assert not L.board()['devices']
    L.load('Inter-VLAN routing'); pg.wait_for_timeout(900); still(pg); assert len(L.board()['devices']) == 4
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(600); assert not L.board()['devices']
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(900); still(pg); assert len(L.board()['devices']) == n_cam and not pg.evaluate(OFF), ('delete all -> load lab -> Undo x2', vb(), pg.evaluate(OFF))
    # New workspace -> File > Restore previous workspace -> Ctrl+Z -> Ctrl+Y: whole after Restore and whole after Redo
    L.menu('File', 'New workspace'); pg.wait_for_timeout(700); assert not L.board()['devices']
    L.menu('File', 'Restore previous workspace'); pg.wait_for_timeout(900); still(pg); assert len(L.board()['devices']) == n_cam and not pg.evaluate(OFF), ('Restore previous workspace', vb(), pg.evaluate(OFF))
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(600); assert not L.board()['devices']
    pg.keyboard.press('Control+y'); pg.wait_for_timeout(900); still(pg); assert len(L.board()['devices']) == n_cam and not pg.evaluate(OFF), ('Restore -> Undo -> Redo', vb(), pg.evaluate(OFF))
    assert not L.errors, L.errors; c.close()

    # C) the phone
    c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(900); still(pg); board = L.board(); c.close()
    R = "q=>{const r=document.querySelector(q)?.getBoundingClientRect();return r&&r.width?[r.left,r.top,r.right,r.bottom]:null}"
    apart = lambda x, y: x[2] <= y[0] + 1 or y[2] <= x[0] + 1 or x[3] <= y[1] + 1 or y[3] <= x[1] + 1
    # a stack on a phone: its long names are on the map too
    c = b.new_context(viewport={'width': 1440, 'height': 900}); pg = c.new_page(); L = Lab(pg); L.load('Stacked lab & rack'); pg.wait_for_timeout(900); still(pg); stack = L.board(); c.close()
    c = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True); ph = c.new_page(); ph.add_init_script("localStorage.setItem('network-atlas-builder-v1'," + json.dumps(json.dumps(stack)) + ")"); Lab(ph); ph.wait_for_timeout(1200); still(ph)
    ph.keyboard.press('Alt+0'); ph.wait_for_timeout(500); still(ph); assert not ph.evaluate(OFF), ph.evaluate(OFF); c.close()
    for w, h in ((390, 844), (360, 740)):
        c = b.new_context(viewport={'width': w, 'height': h}, has_touch=True); ph = c.new_page(); ph.add_init_script("if(!sessionStorage.s){sessionStorage.s=1;localStorage.setItem('network-atlas-builder-v1'," + json.dumps(json.dumps(board)) + ")}"); L = Lab(ph); ph.wait_for_timeout(1200); still(ph)
        r = ph.get_by_role('button', name='Select core-1', exact=True).locator('.faceplate, .far-face').first.bounding_box(); ph.touchscreen.tap(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2); ph.wait_for_timeout(900)
        done = ph.locator('.dock-inspector').get_by_role('button', name='Close inspector').first; done.click(); ph.wait_for_timeout(900); still(ph)
        ph.locator('.guide-pill').tap(); ph.wait_for_timeout(700)
        card, bar = ph.evaluate(R, '.live-guide'), ph.evaluate(R, '.sel-toolbar'); assert card and bar and apart(card, bar), (w, card, bar)
        ph.locator('.guide-min').first.tap(); ph.wait_for_timeout(400); assert ph.locator('.guide-pill').count() == 1
        ph.locator('.sel-toolbar button', has_text='CLI').first.click(); ph.wait_for_timeout(900)
        sheet = ph.evaluate(R, '.dock-inspector.is-cli'); inside = lambda q: q and q[1] >= sheet[1] - 1 and q[3] <= sheet[3] + 1
        assert inside(ph.evaluate(R, '.dock-inspector.is-cli .di-head')) and inside(ph.evaluate(R, '.dock-inspector.is-cli .inspector-close')) and inside(ph.evaluate(R, '.dock-inspector.is-cli .live-cli-form')), 'card, Done and the command line are on the sheet as it opens'
        t = ph.evaluate(R, '.dock-inspector.is-cli .live-cli-log'); assert t[3] - t[1] >= 160, ('a real terminal', t)
        dark = ph.evaluate("()=>[...document.querySelectorAll('.dock-inspector.is-cli .inspector-bar .insp-sec')].map(e=>getComputedStyle(e).color.match(/\\d+/g).slice(0,3).reduce((a,x)=>a+ +x,0))"); assert dark and max(dark) < 300, ('quiet tabs are readable on white', dark)
        ph.evaluate("()=>{const s=document.querySelector('.dock-inspector.is-cli');s.scrollTop=s.scrollHeight}"); ph.wait_for_timeout(200)
        assert ph.evaluate("()=>{const e=document.querySelector('.dock-inspector.is-cli .inspector-close'),r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"), 'Done stays in reach when the sheet is scrolled down'
        done.click(); ph.wait_for_timeout(900); assert ph.locator('.map-stage').bounding_box()['height'] > 250, 'Done goes back to the map'
        # a computer: its Desktop is a sheet too, with the command prompt in view
        if ph.locator('.guide-min').count(): ph.locator('.guide-min').first.tap(); ph.wait_for_timeout(300)  # the guide card can lie over the computer
        r = ph.get_by_role('button', name='Select pc-1f-01', exact=True).locator('.faceplate, .far-face').first.bounding_box(); ph.touchscreen.tap(r['x'] + r['width'] / 2, r['y'] + 6); ph.wait_for_timeout(900)
        ph.locator('.dock-inspector').get_by_role('tab', name='Desktop').click(); ph.wait_for_timeout(500); ph.locator('.desktop-tab').get_by_role('tab', name='Command Prompt').click(); ph.wait_for_timeout(500)
        sheet = ph.evaluate(R, '.dock-inspector.is-sheet'); assert sheet and inside(ph.evaluate(R, '.dock-inspector.is-sheet .inspector-close')) and inside(ph.evaluate(R, '.dock-inspector.is-sheet .term-row')), (w, sheet, ph.evaluate(R, '.dock-inspector.is-sheet .term-row'))
        # …and the same sheet when the Desktop is opened from one of its ports; the port's own settings keep the normal panel
        ph.locator('.dock-inspector').get_by_role('tab', name='Physical').click(); ph.wait_for_timeout(400); ph.locator('.dock-inspector button', has_text='→ access-1').first.click(); ph.wait_for_timeout(700)
        assert ph.get_by_role('dialog', name='Port settings').count() == 1 and ph.locator('.dock-inspector.is-sheet').count() == 0, 'port settings: the normal panel'
        ph.locator('.dock-inspector').get_by_role('tab', name='Desktop').click(); ph.wait_for_timeout(500); ph.locator('.desktop-tab').get_by_role('tab', name='Command Prompt').click(); ph.wait_for_timeout(500)
        sheet = ph.evaluate(R, '.dock-inspector.is-sheet'); assert sheet and inside(ph.evaluate(R, '.dock-inspector.is-sheet .inspector-close')) and inside(ph.evaluate(R, '.dock-inspector.is-sheet .term-row')), ('from a port', w, sheet)
        i = ph.locator('.desktop-tab .term-row input'); i.fill('ipconfig'); i.press('Enter'); ph.wait_for_timeout(300); assert '10.10.10.11' in ph.locator('.desktop-tab .term-log').inner_text()
        done.click(); ph.wait_for_timeout(900); assert ph.locator('.map-stage').bounding_box()['height'] > 250
        assert not L.errors, L.errors; c.close()
    b.close()
print(f'fit: {len(labs)} labs whole on opening and after Fit, one Undo per lab load, phone guide card and CLI sheet: passed')
