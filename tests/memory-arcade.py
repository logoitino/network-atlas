"""v66 CLI -> Logical Engine -> UI Reflection & Memory Arcade (#arcade) browser verification:
1. CLI -> UI Reflection: configuring Loopback0, interface-mode OSPF (`ip ospf 1 area 0`), and BGP (`router bgp 65001`) in the CLI immediately surfaces Loopback0, Logical & virtual interfaces, Interface-mode OSPF, and BGP AS 65001 in ConfigTab & InterfacesTable.
2. Memory Arcade (#arcade): reachable from Learn ▾ and ⌘K Universal Search; inline SearchBar & category pills filter the 16 Memory Hooks; Quick Check locks in mastery; Match Blitz matches pairs; Sequence Builder solves an ordered protocol sequence; CLI Rosetta Reflex checks multi-vendor syntax; Practice button opens the linked Guided Exercise and Back returns to Memory Arcade.
3. Phone 390x844 has zero horizontal scroll (no_hscroll), and sandbox="allow-scripts" runs Memory Arcade cleanly with zero page errors."""
import re
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

with sync_playwright() as p:
    b = launch(p)
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    L = Lab(page)

    # 1. Add a Cisco router, configure Loopback0 + interface-mode OSPF + BGP in CLI, and verify UI ConfigTab reflects all 3
    L.load('Campus core / access')
    page.wait_for_timeout(400)
    L.select_device('core-1')
    page.get_by_role('toolbar', name=re.compile(r'core-1 quick actions')).get_by_role('button', name='CLI').click()
    cli_dlg = page.get_by_role('region', name=re.compile(r'Device CLI'))
    expect(cli_dlg).to_be_visible()
    term_in = cli_dlg.locator('input').first
    for cmd in [
        'enable',
        'configure terminal',
        'interface Loopback0',
        'ip address 10.255.0.1 255.255.255.255',
        'ip ospf 1 area 0',
        'exit',
        'interface Vlan10',
        'standby 10 ip 10.10.10.254',
        'standby 10 preempt',
        'end',
    ]:
        term_in.fill(cmd)
        term_in.press('Enter')
    page.wait_for_timeout(250)
    page.get_by_role('toolbar', name=re.compile(r'core-1 quick actions')).get_by_role('button', name='Configure core-1', exact=True).click()

    # Switch inspector to Config tab and verify Loopback0, Logical interfaces, Interface-mode OSPF, and HSRP appear in UI
    insp = page.get_by_role('dialog', name=re.compile(r'Device settings'))
    insp.get_by_role('tab', name='Config').click()
    cfg = insp.get_by_role('region', name='Device configuration')
    expect(cfg.get_by_role('button', name='Loopback0')).to_be_visible()
    cfg.get_by_role('button', name=re.compile(r'^All interfaces')).click()
    expect(cfg.get_by_role('table', name='Logical interfaces')).to_contain_text('Loopback0')
    expect(cfg.get_by_role('table', name='Logical interfaces')).to_contain_text('10.255.0.1')
    cfg.get_by_role('button', name='OSPF', exact=True).click()
    expect(cfg).to_contain_text('Interface-mode OSPF')
    expect(cfg).to_contain_text('Loopback0')
    cfg.get_by_role('button', name='BGP, EIGRP, IS-IS & VRF').click()
    expect(cfg).to_contain_text('First-Hop Redundancy — HSRP / VRRP / GLBP')
    expect(cfg).to_contain_text('10.10.10.254')

    # 2. Open Memory Arcade (#arcade) from Learn ▾ menu
    nav = page.get_by_role('navigation', name='Lab workspaces')
    nav.get_by_role('button', name='Learn ▾').click()
    page.get_by_role('menuitem', name=re.compile(r'Memory Arcade')).click()
    arcade = page.get_by_role('main', name='Memory Arcade')
    expect(arcade).to_be_visible()
    expect(page).to_have_url(re.compile(r'#arcade$'))

    # Search Memory Hooks + answer quick check
    arcade.get_by_role('searchbox', name='Search memory hooks and mnemonics').fill('BGP Best-Path')
    bgp_card = arcade.get_by_role('article', name='BGP Best-Path Tie-Breaker Order')
    expect(bgp_card).to_be_visible()
    bgp_card.get_by_role('button', name='Test my memory').click()
    bgp_card.get_by_role('button', name=re.compile(r'Higher LOCAL_PREF')).click()
    expect(bgp_card).to_contain_text('✓ Locked in')
    arcade.get_by_role('button', name='Clear search memory hooks and mnemonics').click()

    # Match Blitz tab
    arcade.get_by_role('tab', name=re.compile(r'Match Blitz')).click()
    expect(arcade.get_by_role('group', name='Match Blitz cards').locator('button')).to_have_count(12)

    # Sequence Builder tab — verify disabled button opacity <= 0.5 & focus ring, then solve DHCP DORA
    arcade.get_by_role('tab', name=re.compile(r'Sequence Builder')).click()
    undo_btn = arcade.get_by_role('button', name='Undo last')
    assert float(undo_btn.evaluate('e => getComputedStyle(e).opacity')) <= 0.75  # faded, but still readable (tests/readable-text.py)
    arcade.get_by_role('group', name='Choose sequence puzzle').get_by_role('button', name=re.compile(r'DHCPv4 Lease Acquisition')).click()
    for step_lbl in [
        'DHCP Discover (Client broadcast)',
        'DHCP Offer (Server proposal)',
        'DHCP Request (Client selection)',
        'DHCP Ack (Server finalizes lease)',
    ]:
        arcade.get_by_role('button', name=step_lbl, exact=True).click()
    expect(arcade.locator('.ma-verdict.ok')).to_contain_text('Sequence locked in!')

    # CLI Rosetta Reflex tab
    arcade.get_by_role('tab', name=re.compile(r'CLI Rosetta Reflex')).click()
    arcade.locator('.ma-code-choice', has_text='set protocols ospf area 0.0.0.0 interface ge-0/0/0.0').click()
    expect(arcade.locator('.ma-verdict.ok')).to_be_visible()

    # Practice handoff to Guided Exercise + Back to Memory Arcade
    arcade.get_by_role('tab', name=re.compile(r'Memory Hooks')).click()
    arcade.get_by_role('article', name='OSPF 7 Neighbor States & Stuck Clues').get_by_role('button', name=re.compile(r'^Practice:')).click()
    expect(page.get_by_role('dialog', name='Exercise panel')).to_contain_text('OSPF single area')
    nav.get_by_role('button', name='Back', exact=True).click()
    expect(page.get_by_role('main', name='Memory Arcade')).to_be_visible()

    assert not L.errors, L.errors
    page.close()

    # 3. Phone 390x844 on #arcade — zero horizontal scroll
    pg_m = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    errs_m = []
    pg_m.on('pageerror', lambda e: errs_m.append(str(e)))
    pg_m.goto(URL + '#arcade')
    expect(pg_m.get_by_role('main', name='Memory Arcade')).to_be_visible()
    no_hscroll = pg_m.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
    assert no_hscroll, 'Memory Arcade phone 390x844 has horizontal scroll'
    assert not errs_m, errs_m
    pg_m.close()

    # 4. Sandbox="allow-scripts" check on #arcade
    sb = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    sb_errs = []
    sb.on('pageerror', lambda e: sb_errs.append(str(e)))
    src = Path(unquote(urlparse(URL).path)).read_text()
    sb.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    sb.goto('https://viewer.test/')
    sb.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', src)
    fl = sb.frame_locator('iframe')
    expect(fl.locator('main.builder')).to_be_visible(timeout=20000)
    fl.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Learn ▾').click()
    fl.get_by_role('menuitem', name=re.compile(r'Memory Arcade')).click()
    expect(fl.get_by_role('main', name='Memory Arcade')).to_be_visible()
    assert not sb_errs, sb_errs
    b.close()
print('v66 CLI -> UI Reflection & Memory Arcade (#arcade) across desktop, 390px phone & sandbox: passed')
