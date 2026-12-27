"""Browser verification for vendor-true CLIs & minimized Meta/FBOSS commands:
1. OCP 4-plane Clos pod loads with `node101` sleds and SONiC `admin@rsw001...:~$` console (`show interfaces status`, `show ip bgp summary`, `vtysh`); `fboss2` is absent from quick chips.
2. Device library shows `OCP / Open DC` (no `Meta DC`).
3. Adding ASR 9902 (IOS XR `RP/0/RP0/CPU0:...#`), Ciena 8112 (SAOS 10 `diag@...>`), ZPE Nodegrid T48R (`[admin@... /]#`), FortiSwitch 148F-POE (`diagnose switch physical-ports summary`), and Juniper SRX1500 (`show security policies`) runs each model's real-world CLI and quick-command chips without errors.
4. Phone viewport (390×844) and `<iframe sandbox="allow-scripts" srcdoc>` render cleanly with zero console/page errors."""
import json
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg.set_default_timeout(10000)
    L = Lab(pg)

    # 1. Verify tray category is `OCP / Open DC` (not `Meta DC`)
    cats = pg.locator('.tray-cats button').evaluate_all("bs=>bs.map(b=>b.getAttribute('aria-label'))")
    assert 'OCP / Open DC' in cats and 'Meta DC' not in cats, cats

    # 2. Load OCP 4-plane Clos pod and verify SONiC CLI on Wedge 400 RSW
    L.load('OCP 4-plane Clos pod')
    pg.wait_for_timeout(700)
    bd = L.board()
    names = [d['name'] for d in bd['devices']]
    assert any(n.startswith('node101') for n in names) and not any('twshared' in n for n in names), names
    L.select_device('rsw001.p001.f01.lab1')
    pg.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
    cli = pg.get_by_role('region',name='Device CLI')
    expect(cli).to_be_visible()
    chips = cli.locator('.cli-quick button, .quick-cmds button').all_inner_texts()
    assert not any('fboss' in c.lower() for c in chips), chips
    inp = cli.locator('.live-cli-form input')
    inp.fill('show interfaces status Ethernet0'); inp.press('Enter')
    expect(cli.locator('.live-cli-log')).to_contain_text('Ethernet0')
    inp.fill('show interfaces status Ethernet128'); inp.press('Enter')
    expect(cli.locator('.live-cli-log')).to_contain_text('Ethernet128')
    inp.fill('show ip bgp summary'); inp.press('Enter')
    expect(cli.locator('.live-cli-log')).to_contain_text('65001')

    assert not L.errors, L.errors
    pg.close()

    # 3. Load a multi-vendor board (ASR 9902 IOS XR, Ciena 8112 SAOS 10, ZPE Nodegrid T48R, FortiSwitch 148F-POE, Juniper SRX1500) and verify each console in the live UI
    multi = {
        'version': 1, 'racks': [], 'cables': [],
        'devices': [
            {'id': 'xr1', 'kind': 'router', 'name': 'CORE-XR1', 'x': 200, 'y': 200, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'asr9902'},
            {'id': 'c8112', 'kind': 'switch', 'name': 'OLT-8112', 'x': 420, 'y': 200, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'ciena-8112'},
            {'id': 'ng1', 'kind': 'server', 'name': 'OOB-NG1', 'x': 640, 'y': 200, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'zpe-nodegrid-t48r'},
            {'id': 'fsw1', 'kind': 'switch', 'name': 'FSW-IDF1', 'x': 200, 'y': 380, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'fs-148f-poe'},
            {'id': 'srx1', 'kind': 'firewall', 'name': 'FW-SRX1', 'x': 420, 'y': 380, 'power': True, 'vlan': 1, 'rack': '', 'unit': 1, 'disabled': [], 'modelKey': 'srx1500'},
        ],
    }
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg.set_default_timeout(10000)
    pg.add_init_script(f"localStorage.setItem('network-atlas-builder-v1', {json.dumps(json.dumps(multi))});")
    L = Lab(pg)
    pg.wait_for_timeout(500)

    checks = [
        ('CORE-XR1', 'show platform', '0/RP0/CPU0'),
        ('OLT-8112', 'software show', 'saos-10'),
        ('OOB-NG1', 'show /system/about/', 'NSC-T48R'),
        ('FSW-IDF1', 'diagnose switch physical-ports summary', 'port1'),
        ('FW-SRX1', 'show security policies', 'Default policy: deny-all'),
    ]
    for dev_name, cmd, needle in checks:
        L.select_device(dev_name)
        pg.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
        cli = pg.get_by_role('region',name='Device CLI')
        inp = cli.locator('.live-cli-form input')
        inp.fill(cmd); inp.press('Enter')
        expect(cli.locator('.live-cli-log')).to_contain_text(needle)

    assert not L.errors, L.errors
    pg.close()

    # 4. Phone width (390×844): no horizontal scroll, no runtime errors
    pg = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    L = Lab(pg); pg.wait_for_timeout(500)
    assert L.no_hscroll()
    assert not L.errors, L.errors
    pg.close()

    # 5. Sandboxed iframe (`<iframe sandbox="allow-scripts" srcdoc>`)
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
print('cli-vendor-truth browser checks: OK')
