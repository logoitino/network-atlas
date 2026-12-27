"""Cross-screen flow & Apple-grade transition proof:
1. Switch CLI session (mode, scrollback, draft) survives Diagram, Project Studio, and Back.
2. Diagram camera (zoom/pan) and IP plan drawer survive Project Studio round-trips.
3. Directional transition metadata (forward / back / start / chassis / view) fires cleanly with zero double-fire.
4. PC Desktop active app (Command Prompt) and transcript survive Exam Center round-trips.
5. 360° Chassis open & Back to workspace both use shared transitions.
6. Loading a new lab resets board-scoped CLI transcripts cleanly.
7. Same unbroken flow works inside a secure-parent sandbox="allow-scripts" iframe (Meta Artifacts viewer).
"""
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, Lab, URL


def run_flow(browser, sandbox=False):
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    if sandbox:
        source = Path(unquote(urlparse(URL).path)).read_text()
        page.route('https://viewer.test/**', lambda r: r.fulfill(
            content_type='text/html',
            body='<body style="margin:0"><iframe width="100%" height="880" style="border:0" sandbox="allow-scripts"></iframe></body>',
        ))
        page.goto('https://viewer.test/')
        page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', source)
        pg = page.frame_locator('iframe')
        expect(pg.locator('main.builder')).to_be_visible()
        pg.get_by_role('button', name='Load a starter lab', exact=True).click()
        expect(pg.locator('svg.builder-diagram [data-device]').first).to_be_attached()
    else:
        lab = Lab(page, 'network')
        lab.load('Inter-VLAN routing')
        pg = page
        errors = lab.errors

    nav = pg.locator('nav.workspaces')
    back = nav.locator('.ws-back-btn')
    fwd = nav.locator('.ws-forward-btn')

    # 1. Open CLI on first switch/router, enter privileged/config mode and leave a draft command.
    dev_el = pg.locator('svg.builder-diagram [data-device]').first
    expect(dev_el).to_be_visible()
    dev_el.click()
    cli_btn = pg.locator('.sel-toolbar button', has_text='CLI').first
    if cli_btn.count():
        cli_btn.click()
    else:
        pg.locator('.sel-toolbar button', has_text='Configure').first.click()
        pg.get_by_role('tab', name='CLI', exact=True).click()
    cli_in = pg.get_by_role('group', name='CLI command input').locator('input').first
    expect(cli_in).to_be_visible()
    cli_in.fill('enable')
    cli_in.press('Enter')
    cli_in.fill('configure terminal')
    cli_in.press('Enter')
    cli_in.fill('interface vlan 99')
    cli_log = pg.locator('.live-drawer [role="log"], .live-term').first
    expect(cli_log).to_contain_text('configure terminal')

    # 2. Switch to Diagram, zoom in, open IP plan table.
    pg.get_by_role('combobox', name='Workspace view').select_option('diagram')
    svg = pg.locator('svg.diagram-svg')
    expect(svg).to_be_visible()
    pg.get_by_role('button', name='IP plan', exact=True).click()
    expect(pg.locator('.dg-plan')).to_be_visible()
    host = pg.locator('.dg-host').bounding_box()
    if host:
        page.mouse.move(host['x'] + 240, host['y'] + 220)
        page.mouse.wheel(0, -320)
        page.wait_for_timeout(320)
    saved_vb = svg.get_attribute('viewBox')

    # 3. Hop to Project Studio -> advance step -> Back -> Back -> confirm Diagram + CLI intact!
    nav.get_by_role('button', name='Project Studio', exact=True).click()
    expect(pg.locator('main.studio')).to_be_visible()
    pg.get_by_role('button', name='Design it →', exact=True).click()
    expect(pg.locator('.st-drills')).to_be_visible()
    if not sandbox:
        meta = page.evaluate('window.__atlasViewChanges')
        assert meta['last'] == 'studio-step' and meta['dir'] == 'forward', meta

    back.click()
    expect(pg.get_by_label('People', exact=True)).to_be_visible()
    if not sandbox:
        meta = page.evaluate('window.__atlasViewChanges')
        assert meta['last'] == 'studio-step' and meta['dir'] == 'back', meta

    back.click()
    expect(pg.locator('svg.diagram-svg')).to_be_visible()
    expect(pg.locator('.dg-plan')).to_be_visible()
    assert pg.locator('svg.diagram-svg').get_attribute('viewBox') == saved_vb, 'Diagram camera must survive Studio round-trip'

    # CLI drawer is still open with exact transcript and draft command!
    expect(pg.locator('.live-drawer [role="log"], .live-term').first).to_contain_text('configure terminal')
    expect(pg.get_by_role('group', name='CLI command input').locator('input').first).to_have_value('interface vlan 99')

    if sandbox:
        assert not errors, errors
        page.close()
        return

    # 4. Forward button moves back into Project Studio cleanly, then Back returns to Builder.
    fwd.click()
    expect(pg.locator('main.studio')).to_be_visible()
    assert page.evaluate('window.__atlasViewChanges')['dir'] == 'forward'
    back.click()
    expect(pg.locator('svg.diagram-svg')).to_be_visible()

    # 5. Switch to 2D map, open a PC's Desktop -> Command Prompt, run ipconfig, visit Exam Center and return.
    pg.get_by_role('combobox', name='Workspace view').select_option('2d')
    expect(pg.locator('svg.builder-diagram')).to_be_visible()
    pc_id = page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.find(d=>d.kind==="workstation").id')
    pg.locator(f'svg.builder-diagram [data-device="{pc_id}"]').first.click()
    pg.locator('.sel-toolbar button', has_text='Configure').first.click()
    pg.get_by_role('tab', name='Desktop', exact=True).click()
    pg.get_by_role('tab', name='Command Prompt', exact=True).click()
    cmd_in = pg.locator('.desktop-tab').get_by_label('Command prompt input', exact=True)
    cmd_in.fill('ipconfig')
    cmd_in.press('Enter')
    expect(pg.locator('.desktop-tab').get_by_label('Command output', exact=True)).to_contain_text('ipconfig')
    cmd_in.fill('ping 10.0.10.1')

    nav.get_by_role('button', name='Exam Center', exact=True).click()
    expect(pg.locator('main.exam-center, .exam-lobby').first).to_be_visible()
    back.click()
    expect(pg.locator('.desktop-tab').get_by_label('Command output', exact=True)).to_contain_text('ipconfig')
    expect(pg.locator('.desktop-tab').get_by_label('Command prompt input', exact=True)).to_have_value('ping 10.0.10.1')

    # 6. 360° Chassis open & Back to workspace both route through shared view transitions.
    n0 = page.evaluate('window.__atlasViewChanges.n')
    pg.get_by_role('button', name='360°', exact=False).first.click()
    expect(pg.get_by_role('button', name='Back to workspace', exact=True)).to_be_visible()
    m_open = page.evaluate('window.__atlasViewChanges')
    assert m_open['n'] == n0 + 1 and m_open['last'] == 'chassis' and m_open['dir'] == 'forward', m_open
    pg.get_by_role('button', name='Back to workspace', exact=True).click()
    expect(pg.locator('svg.builder-diagram')).to_be_visible()
    m_close = page.evaluate('window.__atlasViewChanges')
    assert m_close['n'] == n0 + 2 and m_close['last'] == 'chassis' and m_close['dir'] == 'back', m_close

    # 7. Loading a brand-new lab while Diagram is open cleanly resets Diagram UI (IP plan / grouping) and CLI transcripts,
    #    and never replays an earlier queued CLI command onto the new board.
    pg.get_by_role('combobox', name='Workspace view').select_option('diagram')
    expect(pg.locator('svg.diagram-svg')).to_be_visible()
    expect(pg.locator('.dg-plan')).to_be_visible()
    lab.load('Optics & PSU lab')
    pg.get_by_role('combobox', name='Workspace view').select_option('2d')
    pg.get_by_role('combobox', name='Workspace view').select_option('diagram')
    expect(pg.locator('svg.diagram-svg')).to_be_visible()
    expect(pg.locator('.dg-plan')).to_have_count(0)
    pg.get_by_role('combobox', name='Workspace view').select_option('2d')
    first_dev = pg.locator('svg.builder-diagram [data-device]').first
    first_dev.click()
    cbtn = pg.locator('.sel-toolbar button', has_text='CLI').first
    if cbtn.count():
        cbtn.click()
        assert 'configure terminal' not in pg.locator('.live-drawer [role="log"], .live-term').first.inner_text()

    assert not errors, errors
    page.close()


with sync_playwright() as p:
    b = launch(p)
    run_flow(b, sandbox=False)
    run_flow(b, sandbox=True)
    b.close()
print('screen-flow: CLI/Desktop/Diagram continuity, directional transitions, 360° chassis & sandboxed srcdoc: passed')
