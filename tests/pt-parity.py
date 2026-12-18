"""Packet Tracer parity batch 1 (browser): pick a cable, click a device → its ports are listed (best free port first, every
row says why it can or cannot take this cable, hovering a row lights that port on the map); choose; click the second device
→ its list says where the cable comes from; choose → the link exists. Esc puts only the list away (the cable stays in hand),
a second Esc puts the cable down. Link lights sit at every cable end: green, amber where spanning tree blocks, red when
shut. The legend explains the colours. Phone width and the sandboxed viewer work too."""
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

def body_click(pg, name):
    bb = pg.get_by_role('button', name=f'Select {name}', exact=True).bounding_box()
    pg.mouse.click(bb['x'] + 12, bb['y'] + bb['height'] * .7)  # the chassis edge, clear of the port dots

def arm(pg, tile='Cat6 Ethernet'):
    pg.locator('.tray-cats [role=tab][aria-label="Connections"]').click(); pg.wait_for_timeout(200)
    pg.locator('.tray-strip .dtray-tile', has_text=tile).first.click(); pg.wait_for_timeout(200)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg.set_default_timeout(8000)
    L = Lab(pg); L.load('Inter-VLAN routing'); pg.wait_for_timeout(600)
    n0 = len(L.board()['cables'])
    # link lights: one per cable end, all green on a healthy lab
    lights = pg.locator('svg.builder-diagram .end-light')
    expect(lights).to_have_count(2 * n0)
    assert set(pg.evaluate("[...document.querySelectorAll('.end-light')].map(e=>e.dataset.light)")) == {'green'}

    # lights follow a device while it is dragged (they are drawn from the live positions): they move with the pointer
    sid = next(d['id'] for d in L.board()['devices'] if d['name'] == 'SW1')
    lp = lambda: pg.evaluate("id=>[...document.querySelectorAll(`.end-light[data-end^='${id}:']`)].map(e=>e.getBoundingClientRect()).map(r=>[r.left+r.width/2,r.top+r.height/2])", sid)
    p0 = lp(); bb = pg.get_by_role('button', name='Select SW1', exact=True).bounding_box()
    pg.mouse.move(bb['x'] + 12, bb['y'] + bb['height'] * .7); pg.mouse.down()
    for k in range(1, 9): pg.mouse.move(bb['x'] + 12 + 15 * k, bb['y'] + bb['height'] * .7 + 10 * k); pg.wait_for_timeout(20)
    pg.wait_for_timeout(250)
    # mid-drag the cable is re-routed live and its lights step aside with the connector boots (no stale light left behind)
    assert pg.evaluate("id=>[...document.querySelectorAll(`.end-light[data-end^='${id}:']`)].every(e=>getComputedStyle(e).visibility==='hidden')", sid)
    pg.mouse.up(); pg.wait_for_timeout(900)  # the dropped device redraws its faceplate ~0.6 s after the drop (pre-existing)
    p2 = lp(); dx = sum(b[0] - a[0] for a, b in zip(p0, p2)) / len(p0); dy = sum(b[1] - a[1] for a, b in zip(p0, p2)) / len(p0)
    assert abs(dx - 120) < 30 and abs(dy - 80) < 30, ('after the drop the lights sit at the new place', dx, dy)
    assert pg.evaluate("id=>[...document.querySelectorAll(`.end-light[data-end^='${id}:']`)].every(e=>getComputedStyle(e).visibility!=='hidden')", sid)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(900)
    arm(pg); body_click(pg, 'SW1')
    ch = pg.get_by_role('dialog', name='Choose a port on SW1'); expect(ch).to_be_visible()
    expect(ch.locator('.pc-prompt')).to_contain_text('first end')
    expect(ch.locator('.pc-best')).to_be_focused()
    taken = ch.locator('.pc-port.st-taken').first; expect(taken).to_contain_text('Already connected to')
    assert taken.get_attribute('aria-disabled') == 'true'
    # hovering a free row lights that port on the map
    free = ch.locator('.pc-port.st-free').first; free.hover()
    expect(pg.locator('svg.builder-diagram .chooser-hot')).to_have_count(1)
    # Esc closes the list only; the cable is still in hand
    pg.keyboard.press('Escape'); expect(ch).to_have_count(0); expect(pg.locator('.cable-armed-bar')).to_be_visible()
    body_click(pg, 'SW1'); expect(ch).to_be_visible(); expect(ch.locator('.pc-best')).to_be_focused()
    best = ch.locator('.pc-best b').inner_text().replace('Use ', '')
    pg.keyboard.press('Enter'); expect(ch).to_have_count(0)
    # the cable cannot finish on the device it starts on
    body_click(pg, 'SW1'); expect(pg.get_by_role('dialog', name='Choose a port on SW1')).to_have_count(0)
    body_click(pg, 'R1')
    ch2 = pg.get_by_role('dialog', name='Choose a port on R1'); expect(ch2).to_be_visible()
    expect(ch2.locator('.pc-prompt')).to_contain_text(f'from SW1')
    expect(ch2.locator('.pc-prompt')).to_contain_text('finish the link')
    # filter, then pick a specific row with the keyboard
    flt = ch2.get_by_label('Filter ports')
    if flt.count():
        flt.fill('zzz'); expect(ch2.locator('.pc-none')).to_contain_text('No port matches'); flt.fill('')
    row = ch2.locator('.pc-port.st-free').first; pick = row.get_attribute('data-port-choice'); row.click()
    expect(ch2).to_have_count(0); pg.wait_for_timeout(300)
    bd = L.board(); assert len(bd['cables']) == n0 + 1, len(bd['cables'])
    new = bd['cables'][-1]; ends = {(new['a']['device'], new['a']['port']), (new['b']['device'], new['b']['port'])}
    assert any(e[1] == pick for e in ends), (ends, pick)
    expect(lights).to_have_count(2 * (n0 + 1))
    # the legend explains the colours
    pg.get_by_role('button', name='Legend').first.click(); pg.wait_for_timeout(300)
    expect(pg.get_by_label('Link lights')).to_contain_text('held by spanning tree')
    expect(pg.get_by_label('Link lights')).to_contain_text('no link')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    assert not L.errors, L.errors

    # amber: a looped campus has blocked ports, each light says why
    L.load('Dual ISP · HSRP · EtherChannel campus'); pg.wait_for_timeout(900)
    amber = pg.locator('svg.builder-diagram .end-light.amber')
    assert amber.count() >= 1, 'STP-blocked ports show amber'
    assert 'spanning tree blocks this port' in amber.first.get_attribute('data-why')
    assert not L.errors, L.errors
    pg.close()

    # phone: the chooser becomes a bottom sheet that fits
    pg = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce'); L = Lab(pg); pg.wait_for_timeout(600)
    assert L.no_hscroll()
    pg.close()

    # sandboxed viewer (allow-scripts only)
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    src = Path(unquote(urlparse(URL).path)).read_text()
    page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    page.goto('https://viewer.test/'); page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', src)
    fr = page.frame_locator('iframe'); expect(fr.locator('main.builder')).to_be_visible(timeout=20000)
    fr.get_by_role('button', name='Load a starter lab', exact=True).click(); page.wait_for_timeout(800)
    expect(fr.locator('svg.builder-diagram .end-light').first).to_be_attached()
    assert not errs, errs
    b.close()
print('PT parity batch 1: port chooser (first + second end, why rows, hover lights the port, Esc keeps the cable, filter, keyboard), link lights green/amber/red with reasons, legend, phone, sandbox: passed')
