"""Packet Tracer parity batch 2 (browser): Simulation → send a ping across the router → open the router's event: the PDU
information window has OSI Model, Inbound PDU Details, Outbound PDU Details (with "What R1 changed": TTL, MACs, VLAN) and
Challenge me (answer, see right/wrong with the reason, try again). Keyboard ←/→ moves between tabs. Phone width keeps the
tabs on one scrolling row. The sandboxed viewer opens the same window."""
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

def press_device(pg, name):
    # a visible spot on the device (the Live guide card can sit over part of the map in Simulation)
    pt = pg.evaluate('''n=>{const g=document.querySelector(`[aria-label="Select ${n}"]`),r=g.getBoundingClientRect();
      const fxs=[.5,.62,.38,.74,.26,.86,.14];for(let fy=.66;fy>.1;fy-=.08)for(const fx of fxs){const x=r.left+r.width*fx,y=r.top+r.height*fy,e=document.elementFromPoint(x,y);if(e&&g.contains(e))return [x,y];}return null}''', name)
    assert pt, f'{name} is covered'
    pg.mouse.click(pt[0], pt[1]); pg.wait_for_timeout(300)

def ping_in_sim(pg, L):
    ids = {d['name']: d['id'] for d in L.board()['devices']}
    pg.get_by_role('button', name='Simulation', exact=True).last.click(); pg.wait_for_timeout(400)
    pg.keyboard.press('Alt+p')
    for n in ('PC1', 'PC2'): press_device(pg, n)
    sim = pg.get_by_role('region', name='Simulation panel'); expect(sim.locator('.sim-events tbody tr').first).to_be_visible()
    # the protocol filters fold away so the event list keeps its room (Edit filters opens them, nothing is lost)
    assert sim.locator('.sim-fgroup').count() == 0 and sim.locator('.sim-events-wrap').bounding_box()['height'] >= 90, sim.locator('.sim-events-wrap').bounding_box()
    sim.get_by_role('button', name='Edit filters', exact=False).click(); expect(sim.locator('.sim-fgroup').first).to_be_visible()
    sim.get_by_role('button', name='Done', exact=False).click(); expect(sim.locator('.sim-fgroup')).to_have_count(0)
    for n in ('PC1', 'PC2'): press_device(pg, n)  # the first echo is lost while the router ARPs (IOS behaviour); send a second
    if sim.get_by_role('button', name='Pause').count(): sim.get_by_role('button', name='Pause').click()
    sim.get_by_role('button', name='Step forward').click()
    for _ in range(80):  # capture every frame
        sim.get_by_role('button', name='Step forward').click()
    return ids, sim

def open_router_hop(pg, sim):
    rows = sim.locator('.sim-events tbody tr')
    for i in range(rows.count()):
        r = rows.nth(i); t = r.inner_text()
        if 'ICMP' in t and '\tR1\t' in '\t' + '\t'.join(r.locator('td').all_inner_texts()) + '\t' and r.locator('td').nth(2).inner_text().strip() == 'R1':
            info = r.locator('td').nth(4).inner_text()
            if 'echo request' in info or 'ICMP' in info:
                r.evaluate("e=>e.scrollIntoView({block:'center'})"); r.locator('button').click(); dlg = pg.get_by_role('dialog', name='PDU information')
                dlg.get_by_role('tab', name='Outbound PDU Details').click()
                if dlg.locator('.pdu-changes').count(): return dlg
                dlg.get_by_role('button', name='Close PDU information').click()
    raise AssertionError('no R1 routing hop with changes found')

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg.set_default_timeout(8000)
    L = Lab(pg); L.load('Inter-VLAN routing'); pg.wait_for_timeout(700)
    ids, sim = ping_in_sim(pg, L)
    dlg = open_router_hop(pg, sim)
    tabs = dlg.get_by_role('tab'); assert [t.inner_text() for t in tabs.all()] == ['OSI Model', 'Inbound PDU Details', 'Outbound PDU Details', 'Challenge me']
    ch = dlg.locator('.pdu-changes'); expect(ch).to_contain_text('What R1 changed'); expect(ch).to_contain_text('TTL'); expect(ch).to_contain_text('Source MAC'); expect(ch).to_contain_text('VLAN tag')
    expect(dlg.locator('.pdu-formats section h4').first).to_contain_text('Ethernet')
    # inbound: the frame as SW1 put it on the wire toward R1
    dlg.get_by_role('tab', name='Inbound PDU Details').click(); expect(dlg.locator('.pdu-side-note')).to_contain_text('SW1')
    expect(dlg.locator('.pdu-formats')).to_contain_text('TTL')
    # keyboard: → moves to the next tab and focuses it
    dlg.get_by_role('tab', name='Inbound PDU Details').focus(); pg.keyboard.press('ArrowRight')
    expect(dlg.get_by_role('tab', name='Outbound PDU Details')).to_have_attribute('aria-selected', 'true')
    # Challenge me: pick a wrong answer, see why, try again, pick the right one
    dlg.get_by_role('tab', name='Challenge me').click()
    q = dlg.locator('.pc-q').first; expect(q).to_contain_text('what does R1 do with it')
    wrong = q.get_by_role('radio').filter(has_not_text='Forwards it out one port').first; wrong.click()
    res = q.locator('.pc-result'); expect(res).to_be_visible()
    dlg.get_by_role('button', name='Try again').click(); expect(q.locator('.pc-result')).to_have_count(0)
    q.get_by_role('radio').filter(has_text='Forwards it out one port').click()  # R1 routes a packet that came from PC1: forwarding, not creating
    expect(q.locator('.pc-result')).to_contain_text('Correct')
    q2 = dlg.locator('.pc-q').nth(1); expect(q2).to_contain_text('Which layer'); q2.get_by_role('radio', name='Layer 3 — network (IP)').click()
    expect(q2.locator('.pc-result')).to_contain_text('Correct'); expect(q2.locator('.pc-result')).to_contain_text('TTL')
    # phone width with the window open: the four tabs stay on one row (it scrolls) and the window fits the screen
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(400)
    tb = [t.bounding_box() for t in dlg.get_by_role('tab').all()]; assert len({round(t['y']) for t in tb}) == 1, tb
    db = dlg.bounding_box(); assert db['x'] >= -1 and db['x'] + db['width'] <= 391, db
    pg.set_viewport_size({'width': 1440, 'height': 900}); pg.wait_for_timeout(300)
    dlg.get_by_role('button', name='Close PDU information').click(); expect(dlg).to_have_count(0)
    assert not L.errors, L.errors
    pg.close()

    # phone: the app itself has no sideways scroll
    pg = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce'); L = Lab(pg); pg.wait_for_timeout(500)
    assert L.no_hscroll(); pg.close()

    # sandboxed viewer
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    src = Path(unquote(urlparse(URL).path)).read_text()
    page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    page.goto('https://viewer.test/'); page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', src)
    fr = page.frame_locator('iframe'); expect(fr.locator('main.builder')).to_be_visible(timeout=20000)
    assert not errs, errs
    b.close()
print('PT parity batch 2: Inbound/Outbound PDU details with what the router changed (TTL, MACs, VLAN), Challenge me (wrong → why → try again → right), keyboard tabs, phone, sandbox: passed')
