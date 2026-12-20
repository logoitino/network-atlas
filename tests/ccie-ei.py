"""v64 CCIE Enterprise Infrastructure: 16 singled-out protocol labs, CCIE EI filter & catalog track, and 23-node full-stack lab preset + capstone across desktop, 390px phone & sandbox."""
import os, re
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

with sync_playwright() as p:
    b = launch(p)
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    L = Lab(page)

    # 1. Load the 23-node CCIE Enterprise Infrastructure v1.2 preset from File -> Load lab
    L.load('CCIE Enterprise Infrastructure v1.2 (23-node)')
    brd = L.board()
    names = {d['name'] for d in brd['devices']}
    for req in ('ISP-R1', 'WAN-R1', 'WAN-R2', 'FW-1', 'FW-2', 'CORE-R1', 'CORE-R2', 'CORE-R3', 'CORE-R4',
                'DISTR-R1', 'DISTR-R2', 'DISTR-R3', 'DISTR-R4', 'ACCESS-SW1', 'ACCESS-SW2', 'ACCESS-SW3', 'ACCESS-SW4',
                'PC1', 'PC2', 'Linux-Server', 'PC3', 'PC4', 'Win-Server'):
        assert req in names, f'missing node {req}'

    # 2. Verify full-page Guided Exercises catalog shows the 16-technology CCIE EI track + 23-node capstone
    page.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Learn ▾').click()
    page.get_by_role('menuitem', name='Guided exercises', exact=True).click()
    ccie_track = page.get_by_role('region', name='Guided exercise catalog')
    expect(ccie_track.get_by_role('heading', name=re.compile(r'CCIE Enterprise Infrastructure v1\.2'))).to_be_visible()
    expect(ccie_track.get_by_role('button', name='Practice GRE Tunnel: open focused lab')).to_be_visible()
    expect(ccie_track.get_by_role('button', name='Practice VXLAN EVPN: open focused lab')).to_be_visible()
    ccie_track.get_by_role('button', name='Open CCIE Enterprise Infrastructure v1.2 23-Node Full-Stack Lab').click()

    # 3. Verify Exercise panel opens on the 23-node Capstone and Task 1 runs cleanly
    panel = page.get_by_role('dialog', name='Exercise panel')
    expect(panel).to_be_visible()
    expect(panel.get_by_text('0%')).to_be_visible()
    panel.get_by_role('button', name='Show answer').click()
    panel.get_by_role('button', name='Run it').click()
    expect(panel.get_by_text('20%')).to_be_visible()

    # 4. Also verify the CCIE EI filter inside the Exercise panel
    panel.get_by_role('button', name='All exercises').click()
    tracks = panel.get_by_role('group', name='Exercise tracks')
    tracks.get_by_role('button', name='CCIE EI', exact=True).click()
    expect(panel.get_by_text('practice each of the 16 blueprint protocols in isolation', exact=False)).to_be_visible()
    expect(panel.get_by_role('button', name='Start GRE tunnel & GRE-over-IPsec dynamic OSPF routing')).to_be_visible()

    # 5. Phone 390x844 layout check — Exercise panel stays visible cleanly
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_timeout(200)
    expect(panel).to_be_visible()

    # 6. Restricted sandbox="allow-scripts" check (secure parent matching Meta Artifacts viewer)
    html_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'network-atlas-uplink-pilot.html')
    assert os.path.exists(html_path), f'missing {html_path}'
    raw_html = open(html_path, 'r', encoding='utf-8').read()
    sb_page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    sb_errs = []
    sb_page.on('pageerror', lambda e: sb_errs.append(str(e)))
    sb_page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    sb_page.goto('https://viewer.test/')
    sb_page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', raw_html)
    fl = sb_page.frame_locator('iframe')
    expect(fl.locator('main.builder')).to_be_visible(timeout=20000)
    fl.get_by_role('button', name='Load a starter lab', exact=True).click()
    fl.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Learn', exact=True).click()
    fl.locator('.menu-list').last.get_by_role('menuitem', name=re.compile(r'^Guided exercises')).click()
    sb_panel = fl.get_by_role('dialog', name='Exercise panel')
    sb_panel.get_by_role('group', name='Exercise tracks').get_by_role('button', name='CCIE EI', exact=True).click()
    expect(sb_panel.get_by_role('button', name='Start Enterprise VRF-Lite multi-tenant routing table isolation')).to_be_visible()
    assert not sb_errs, sb_errs
    assert not L.errors, L.errors
    b.close()
print('CCIE EI 16 protocol labs + 23-node full-stack lab preset & capstone passed across desktop, phone & sandbox')
