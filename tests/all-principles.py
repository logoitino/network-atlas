"""Browser verification for v62 Complete Network Engineering Principles, Protocols, Appliances & Vendor CLIs:
1. F5 BIG-IP r2800 (`tmsh`), Cisco SNS-3615 ISE (`ADE-OS`), Cradlepoint E3000 5G (`NetCloud OS`), and MikroTik CCR2004 (`RouterOS v7`) render on the live board and execute their real-world CLIs & quick-command chips with zero errors.
2. Live IS-IS adjacency & IIH hello capture (`Simulate -> Capture protocol hellos` includes `ISIS: 2 frames sent`) across Cisco IOS-XE + IOS XR.
3. Phone viewport (390×844) and `<iframe sandbox="allow-scripts" srcdoc>` offline HTML render cleanly with zero console/page errors."""
import json
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

with sync_playwright() as p:
    b = launch(p)

    # 1. Verify all 4 new appliances + IS-IS adjacency + Capture protocol hellos in desktop 1440×900
    board_v62 = {
        'version': 1, 'racks': [],
        'devices': [
            {'id': 'f5a', 'kind': 'firewall', 'name': 'ADC-BIGIP1', 'x': 200, 'y': 180, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'f5-r2800'},
            {'id': 'ise1', 'kind': 'server', 'name': 'ISE-NAC1', 'x': 420, 'y': 180, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'cisco-sns-3615'},
            {'id': 'cp1', 'kind': 'router', 'name': 'WAN-5G1', 'x': 640, 'y': 180, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'cradlepoint-e3000'},
            {'id': 'mk1', 'kind': 'router', 'name': 'CORE-MK1', 'x': 860, 'y': 180, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'mikrotik-ccr2004-16g-2s'},
            {'id': 'r1', 'kind': 'router', 'name': 'ISIS-R1', 'x': 300, 'y': 380, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'c8300-2n2s-4t2x',
             'net': {'ifaces': {'Cu1': {'ip': '172.16.0.1', 'mask': '255.255.255.252', 'isis': {'tag': 'CORE', 'network': 'point-to-point'}}}, 'isis': {'tag': 'CORE', 'net': '49.0001.0000.0000.0001.00', 'isType': 'level-2-only', 'metricStyle': 'wide'}}},
            {'id': 'r2', 'kind': 'router', 'name': 'ISIS-XR2', 'x': 620, 'y': 380, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'asr9902', 'optics': {'Fo1': 'SR'},
             'net': {'ifaces': {'Fo1': {'ip': '172.16.0.2', 'mask': '255.255.255.252', 'routed': True, 'isis': {'tag': 'CORE', 'network': 'point-to-point'}}}, 'isis': {'tag': 'CORE', 'net': '49.0002.0000.0000.0002.00', 'isType': 'level-2-only', 'metricStyle': 'wide'}}},
        ],
        'cables': [
            {'id': 'c12', 'a': {'device': 'r1', 'port': 'Fo1'}, 'b': {'device': 'r2', 'port': 'Fo1'}, 'media': 'fiber', 'type': 'om4-lc-lc'},
        ],
    }
    # Add Fo1 IS-IS on r1 too so c12 forms an L2 adjacency
    board_v62['devices'][4]['optics'] = {'Fo1': 'SR'}
    board_v62['devices'][4]['net']['ifaces'] = {'Fo1': {'ip': '172.16.0.1', 'mask': '255.255.255.252', 'isis': {'tag': 'CORE', 'network': 'point-to-point'}}}

    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg.set_default_timeout(12000)
    pg.add_init_script(f"localStorage.setItem('network-atlas-builder-v1', {json.dumps(json.dumps(board_v62))});")
    L = Lab(pg)
    pg.wait_for_timeout(600)

    checks = [
        ('ADC-BIGIP1', 'show /sys version', 'BIG-IP'),
        ('ISE-NAC1', 'show application status ise', 'Policy Service'),
        ('WAN-5G1', 'status modem', '5G'),
        ('CORE-MK1', '/system resource print', 'CCR2004-16G-2S+'),
        ('ISIS-R1', 'show isis neighbors', 'ISIS-XR2'),
        ('ISIS-XR2', 'show isis neighbors', 'ISIS-R1'),
    ]
    for dev_name, cmd, needle in checks:
        L.select_device(dev_name)
        pg.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
        cli = pg.get_by_role('region',name='Device CLI')
        inp = cli.locator('.live-cli-form input')
        inp.fill(cmd); inp.press('Enter')
        expect(cli.locator('.live-cli-log')).to_contain_text(needle)

    # Also verify Simulate -> Capture protocol hellos emits IS-IS IIH frames!
    L.menu('Simulate', 'Capture protocol hellos')
    pg.wait_for_timeout(400)
    expect(L.status).to_contain_text('ISIS: 2 frames sent')

    assert not L.errors, L.errors
    pg.close()

    # 2. Phone width (390×844): no horizontal scroll, no runtime errors
    pg_m = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    Lm = Lab(pg_m); pg_m.wait_for_timeout(500)
    assert Lm.no_hscroll()
    assert not Lm.errors, Lm.errors
    pg_m.close()

    # 3. Sandboxed iframe (`<iframe sandbox="allow-scripts" srcdoc>`)
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    src = Path(unquote(urlparse(URL).path)).read_text()
    page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    page.goto('https://viewer.test/')
    page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', src)
    fr = page.frame_locator('iframe')
    expect(fr.locator('main.builder')).to_be_visible(timeout=20000)
    assert not errs, errs
    page.close()

    b.close()
print('PASS all-principles (desktop 4 new CLIs + live IS-IS + IIH capture, phone 390x844, sandboxed srcdoc)')
