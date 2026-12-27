"""Resume keeps the board, exact device, and CLI draft across tool/workspace changes."""
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, Lab, URL


def resume_flow(browser, sandbox=False):
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page.set_default_timeout(8000)
    if sandbox:
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        source = Path(unquote(urlparse(URL).path)).read_text()
        page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<body style="margin:0"><iframe width="100%" height="880" style="border:0" sandbox="allow-scripts"></iframe></body>'))
        page.goto('https://viewer.test/')
        page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', source)
        pg = page.frame_locator('iframe')
        pg.get_by_role('button', name='Load a starter lab', exact=True).click()
        pg.get_by_role('button', name='Select SW1', exact=True).press('Enter')
    else:
        lab = Lab(page, 'network')
        lab.load('Inter-VLAN routing'); lab.select_device('SW1')
        pg,errors = page,lab.errors
    pg.locator('.sel-toolbar button', has_text='CLI').first.click()
    cli = pg.get_by_role('group', name='CLI command input').locator('input')
    cli.fill('enable'); cli.press('Enter')
    cli.fill('configure terminal'); cli.press('Enter')
    cli.fill('interface vlan 99')
    inspector = pg.locator('.dock-inspector')
    expect(pg.locator('.live-drawer')).to_contain_text('configure terminal')
    selector = inspector.get_by_role('tab', name='Config', exact=True)
    if not selector.count(): pg.locator('.sel-toolbar button', has_text='Configure').first.click()
    selector.click(); expect(selector).to_have_attribute('aria-selected', 'true')
    nav = pg.get_by_role('navigation', name='Lab workspaces')
    resume = nav.get_by_role('button', name='Resume work', exact=True)
    nav.get_by_role('button', name='Project Studio', exact=True).click()
    expect(pg.locator('main.studio')).to_be_visible()
    if not sandbox: page.set_viewport_size({'width':390,'height':844})
    resume.click()
    nav.get_by_role('button', name='CLI · SW1', exact=True).click()
    expect(cli).to_have_value('interface vlan 99'); expect(cli).to_be_focused()
    expect(pg.locator('.live-cli-form label')).to_contain_text('(config)#')
    expect(pg.locator('.live-drawer')).to_contain_text('configure terminal')
    expect(pg.locator('.live-drawer [role=log]')).not_to_contain_text('interface vlan 99')
    if not sandbox: page.set_viewport_size({'width':1440,'height':900})
    # Dismissing the disclosure must not invoke Builder's Escape handler or close the CLI.
    resume.click(); resume.press('Escape'); expect(cli).to_be_visible()
    resume.click(); nav.get_by_role('button', name='Config · SW1', exact=True).click()
    expect(selector).to_have_attribute('aria-selected','true')
    assert not errors,errors
    if not sandbox:
        lab.menu('View', 'CLI', 'In the side panel, with a second console at the bottom'); page.wait_for_timeout(300)
        # The Console dock is a separate destination and restores even after minimizing.
        page.keyboard.press('Control+j')
        dock = page.get_by_role('region', name='Bottom dock')
        dock.get_by_role('tab', name='Console', exact=True).click()
        dock_input = dock.get_by_role('textbox', name='SW1 console input', exact=True)
        dock_input.fill('show vlan brief')
        dock.get_by_role('button', name='Minimize the bottom dock').click()
        expect(dock_input).to_have_count(0)
        resume.click(); nav.get_by_role('button', name='Console dock · SW1', exact=True).click()
        expect(dock_input).to_have_value('show vlan brief')
        dock.get_by_role('button', name='Close the bottom dock').click()
        assert lab.dev('SW1').get('net', {}).get('svis', {}).get('99') is None
        lab.load('Optics & PSU lab')
        expect(resume).to_have_count(0)
    page.close()


def copy_flow(browser):
    page = browser.new_page(viewport={'width':1280,'height':720},reduced_motion='reduce')
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('blocked'))}})")
    lab = Lab(page, 'network/path')
    pg = page.get_by_role('region', name='Learning path')
    pg.get_by_role('button', name='Send your first ping', exact=True).click()
    guide = page.locator('aside.guide2')
    guide.get_by_role('button', name='Copy', exact=True).click()
    fallback = guide.get_by_role('textbox', name='Commands to copy')
    expect(fallback).to_have_value('ping 192.168.1.11')
    expect(fallback).to_be_focused()
    assert fallback.evaluate('e=>e.selectionEnd-e.selectionStart') == len('ping 192.168.1.11')
    expect(guide.get_by_role('button', name='Copied', exact=True)).to_have_count(0)
    assert not lab.errors,lab.errors
    page.close()

with sync_playwright() as p:
    browser=launch(p)
    resume_flow(browser)
    resume_flow(browser,sandbox=True)
    copy_flow(browser)
    browser.close()
print('Resume work: CLI mode/draft/focus, exact Config tab, narrow toolbar, board reset, sandbox and clipboard fallback passed')
