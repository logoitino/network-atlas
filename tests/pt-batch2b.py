"""Packet Tracer parity batch 2b (browser): Simulate → Capture protocol hellos plays one round of the control plane's own
frames in Simulation: STP BPDUs, CDP, LLDP and HSRP hellos appear in the event list; a BPDU opens with its 802.3 + SNAP
header and the root bridge, and Challenge me calls it a layer 2 frame the switch creates. The empty Simulation list offers
the same capture; phone width and the sandboxed viewer load without errors."""
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg.set_default_timeout(8000)
    L = Lab(pg); L.load('Dual ISP · HSRP · EtherChannel campus'); pg.wait_for_timeout(700)
    L.menu('Simulate', 'Capture protocol hellos'); pg.wait_for_timeout(500)
    sim = pg.get_by_role('region', name='Simulation panel'); expect(sim).to_be_visible()
    expect(pg.get_by_role('button', name='Simulation', exact=True).last).to_be_visible()
    expect(L.status).to_contain_text('Protocol hellos:')
    if sim.get_by_role('button', name='Pause').count(): sim.get_by_role('button', name='Pause').click()
    for _ in range(900):  # capture every frame of the round
        if 'done' in sim.locator('.sim-count').inner_text(): break
        sim.get_by_role('button', name='Step forward').click()
    kinds = set(sim.locator('.sim-events tbody .pdu-chip').all_inner_texts())
    assert {'STP', 'CDP', 'LLDP', 'HSRP'} <= kinds, kinds
    # the new CDP kind is filterable in the L2 group
    sim.get_by_role('button', name='Edit filters', exact=False).click()
    expect(sim.locator('.sim-fgroup').filter(has_text='L2').get_by_text('CDP', exact=True)).to_be_visible()
    sim.get_by_role('button', name='Done', exact=False).click()
    # open the first BPDU a switch sends
    row = sim.locator('.sim-events tbody tr').filter(has=pg.locator('.pdu-chip', has_text='STP')).first
    row.evaluate("e=>e.scrollIntoView({block:'center'})"); row.locator('button').click()
    dlg = pg.get_by_role('dialog', name='PDU information'); dlg.get_by_role('tab', name='Outbound PDU Details').click()
    fm = dlg.locator('.pdu-formats'); expect(fm).to_contain_text('IEEE 802.3'); expect(fm).to_contain_text('Root bridge ID'); expect(fm).to_contain_text('Length')
    expect(fm).to_contain_text('PVST+')
    dlg.get_by_role('tab', name='Challenge me').click()
    q = dlg.locator('.pc-q').first; q.get_by_role('radio').filter(has_text='Creates and sends it').click(); expect(q.locator('.pc-result')).to_contain_text('Correct')
    q2 = dlg.locator('.pc-q').nth(1); q2.get_by_role('radio', name='Layer 2 — data link (MAC, VLAN)').click(); expect(q2.locator('.pc-result')).to_contain_text('Correct')
    expect(q2.locator('.pc-result')).to_contain_text('reserved multicast MAC')
    dlg.get_by_role('button', name='Close PDU information').click()
    # an HSRP hello opens with UDP 1985 and the virtual IP
    row = sim.locator('.sim-events tbody tr').filter(has=pg.locator('.pdu-chip', has_text='HSRP')).first
    row.evaluate("e=>e.scrollIntoView({block:'center'})"); row.locator('button').click()
    dlg.get_by_role('tab', name='Outbound PDU Details').click(); expect(dlg.locator('.pdu-formats')).to_contain_text('1985'); expect(dlg.locator('.pdu-formats')).to_contain_text('Virtual IP address')
    dlg.get_by_role('button', name='Close PDU information').click()
    # the panel's own button captures a fresh round
    sim.get_by_role('button', name='Capture protocol hellos').click(); pg.wait_for_timeout(300); expect(L.status).to_contain_text('STP:')
    assert not L.errors, L.errors
    pg.close()

    # a blank board: the empty list offers the capture, which says plainly that nothing runs yet
    pg = b.new_page(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce'); L = Lab(pg); pg.wait_for_timeout(600)
    pg.get_by_role('button', name='Simulation', exact=True).last.click(); pg.wait_for_timeout(400)
    sim = pg.get_by_role('region', name='Simulation panel')
    if sim.locator('.sim-events tbody tr').count() == 0:
        sim.locator('.fine').get_by_role('button', name='capture protocol hellos').click(); pg.wait_for_timeout(300)
        assert 'hellos' in L.status.inner_text().lower(), L.status.inner_text()
    assert not L.errors, L.errors
    pg.close()

    pg = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce'); L = Lab(pg); pg.wait_for_timeout(500); assert L.no_hscroll(); pg.close()

    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    src = Path(unquote(urlparse(URL).path)).read_text()
    page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    page.goto('https://viewer.test/'); page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', src)
    expect(page.frame_locator('iframe').locator('main.builder')).to_be_visible(timeout=20000); assert not errs, errs
    b.close()
print('PT parity batch 2b: Capture protocol hellos (menu + panel + empty state), STP/CDP/LLDP/HSRP in the list, BPDU 802.3+SNAP with root, Challenge me layer 2, HSRP UDP 1985, phone, sandbox: passed')
