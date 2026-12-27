"""v68 Direct-Click CLI Terminal + Real-Life --More-- Pager & Keybindings + Synced Prompt Bar:
Verifies clicking directly inside the CLI terminal screen to type & run commands, real-life Cisco --More--
paging (Space = next page, Enter = next 1 line, q = quit, Shift/Cmd+C ignored), immediate `?` context help
preserving the typed command, two-way live sync with the bottom prompt bar (Explain, Execute, Suggested
next commands), Bottom Dock Console, Host Desktop Command Prompt, Classic Lab Console, multi-vendor devices,
text-selection preservation, 390x844 phone, and sandbox='allow-scripts'."""
import os, re, sys
from pathlib import Path
from urllib.parse import urlparse, unquote
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab, launch, URL
from playwright.sync_api import sync_playwright, expect

OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa'))
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg.set_default_timeout(12000)
    L = Lab(pg)

    # 1. Campus core / access -> open CLI on core-1 (Cisco IOS-XE)
    L.load('Campus core / access')
    pg.wait_for_timeout(500)
    L.select_device('core-1')
    pg.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
    cli_dlg = pg.get_by_role('region',name='Device CLI')
    expect(cli_dlg).to_be_visible()

    log_pre = cli_dlg.locator('.live-cli-log')
    bar_in = cli_dlg.locator('#live-cli-input')
    bar_label = cli_dlg.locator('.live-cli-form label')

    # Click DIRECTLY inside the dark CLI terminal and type commands without touching #live-cli-input!
    log_pre.click(position={'x': 120, 'y': 60})
    assert pg.evaluate("document.activeElement?.classList.contains('cli-direct-input')") is True, "Clicking CLI terminal focuses inline CLI input"

    # Typing directly in CLI live-syncs to bottom #live-cli-input
    pg.keyboard.type('sh ip ')
    expect(bar_in).to_have_value('sh ip ')

    # Pressing `?` directly in CLI immediately prints context help AND keeps `sh ip ` on the prompt line!
    pg.keyboard.press('?')
    expect(log_pre).to_contain_text('Most useful next')
    expect(bar_in).to_have_value('sh ip ')

    # Ctrl+U clears the line in both places
    pg.keyboard.press('Control+u')
    expect(bar_in).to_have_value('')

    # v74: letters typed right after an editing shortcut keep their order, also on a slow machine
    cdp = pg.context.new_cdp_session(pg); cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    for before, keys in (('sh ip ', ('Control+u',)), ('foo', ('Control+w',)), ('', ('Control+a', 'Control+e'))):
        pg.keyboard.type(before)
        for k in keys: pg.keyboard.press(k)
        pg.keyboard.type('show clock'); expect(bar_in).to_have_value('show clock')
        pg.keyboard.press('Control+u'); expect(bar_in).to_have_value('')
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 1})

    # Run `show running-config` directly in the CLI to trigger `--More--`
    pg.keyboard.type('enable')
    pg.keyboard.press('Enter')
    pg.keyboard.type('show running-config')
    pg.keyboard.press('Enter')

    expect(bar_label).to_have_text('--More--')
    expect(log_pre.locator('.cli-more-pill')).to_be_visible()
    lines_initial = len(log_pre.inner_text().splitlines())

    # Pressing Shift must NOT abort `--More--`
    pg.keyboard.press('Shift')
    expect(bar_label).to_have_text('--More--')

    # Pressing Enter advances exactly 1 line
    pg.keyboard.press('Enter')
    lines_after_enter = len(log_pre.inner_text().splitlines())
    assert lines_after_enter == lines_initial + 1, (lines_initial, lines_after_enter)

    # Pressing Space advances a full page (>5 lines)
    pg.keyboard.press(' ')
    lines_after_space = len(log_pre.inner_text().splitlines())
    assert lines_after_space >= lines_after_enter + 5 or '--More--' not in (bar_label.inner_text() or ''), (lines_after_enter, lines_after_space)

    # Trigger `--More--` again and press `q` to quit cleanly
    if '--More--' not in (bar_label.inner_text() or ''):
        pg.keyboard.type('show running-config')
        pg.keyboard.press('Enter')
        expect(bar_label).to_have_text('--More--')
    pg.keyboard.press('q')
    expect(bar_label).not_to_have_text('--More--')
    expect(log_pre).to_contain_text('output truncated')

    # Explain & Execute & Suggested Next Commands still work seamlessly with direct CLI typing!
    log_pre.click(position={'x': 120, 'y': 60})
    pg.keyboard.type('show ip ospf neighbor')
    expect(bar_in).to_have_value('show ip ospf neighbor')
    cli_dlg.get_by_role('button', name='Explain', exact=True).click()
    expect(log_pre).to_contain_text('# show ip ospf neighbor')
    cli_dlg.get_by_role('button', name='Execute', exact=True).click()
    expect(bar_in).to_have_value('')
    pg.wait_for_timeout(50)
    assert pg.evaluate("document.activeElement?.classList.contains('cli-direct-input')") is True, "Focus stays in direct CLI after Execute"

    next_grp = cli_dlg.get_by_role('group', name='Suggested next commands')
    if next_grp.count():
        first_sug = next_grp.locator('button').first
        sug_txt = first_sug.inner_text().rstrip('…')
        first_sug.click()
        expect(bar_in).to_have_value(sug_txt)
        pg.keyboard.press('Control+u')

    # Text selection inside `.live-cli-log` is preserved on click when non-empty
    sel_kept = pg.evaluate("""()=>{
        const sp = document.querySelector('.live-cli-log .hl-line');
        if(!sp) return false;
        const r = document.createRange();
        r.selectNodeContents(sp);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        sp.dispatchEvent(new MouseEvent('click', {bubbles: true}));
        return s.toString().trim().length > 0;
    }""")
    assert sel_kept is True, "Non-collapsed text selection in CLI output must remain intact for copy"
    pg.evaluate("window.getSelection()?.removeAllRanges()")

    # 2. Multi-vendor check: OCP SONiC switch (`rsw001`) direct-in-CLI typing + `| no-more`
    pg.keyboard.press('Escape')
    L.load('OCP 4-plane Clos pod')
    pg.wait_for_timeout(700)
    rsw_name = next(d['name'] for d in L.board()['devices'] if d['name'].startswith('rsw001'))
    L.select_device(rsw_name)
    pg.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
    cli_dlg = pg.get_by_role('region',name='Device CLI')
    cli_dlg.locator('.live-cli-log').click(position={'x': 100, 'y': 50})
    pg.keyboard.type('show interfaces status | no-more')
    pg.keyboard.press('Enter')
    expect(cli_dlg.locator('.live-cli-log')).to_contain_text('Ethernet0')
    expect(cli_dlg.locator('.live-cli-form label')).not_to_have_text('--More--')
    pg.keyboard.press('Escape')

    # 3. Bottom Dock Console direct-click typing + Explain + Execute
    L.menu('View', 'CLI', 'In the side panel, with a second console at the bottom'); pg.wait_for_timeout(300)
    pg.keyboard.press('Control+j')
    dock = pg.locator('.bottom-dock')
    expect(dock).to_be_visible()
    dock.get_by_role('tab', name='Console').click()
    dc_log = dock.locator('.dc-log')
    dc_log.click(position={'x': 100, 'y': 40})
    pg.keyboard.type('show ip bgp summary')
    expect(dock.get_by_role('textbox', name=f'{rsw_name} console input', exact=True)).to_have_value('show ip bgp summary')
    dock.get_by_role('button', name='Explain', exact=True).click()
    expect(dc_log).to_contain_text('# show ip bgp summary')
    dock.get_by_role('button', name='Execute', exact=True).click()
    expect(dc_log).to_contain_text('65001')
    pg.keyboard.press('Control+j')

    # 4. End-device Desktop -> Command Prompt direct-click typing
    L.load('Campus core / access')
    pg.wait_for_timeout(500)
    pc_name = next(d['name'] for d in L.board()['devices'] if d['kind'] in ('workstation', 'laptop'))
    L.select_device(pc_name)
    pg.get_by_role('tab', name='Desktop').click()
    pg.get_by_role('tab', name=re.compile(r'Command Prompt|Terminal')).click()
    term_log = pg.get_by_role('log', name='Command output')
    term_log.click(position={'x': 80, 'y': 40})
    pg.keyboard.type('ping 127.0.0.1')
    expect(pg.get_by_label(re.compile(r'^(Command prompt|Terminal) input$'))).to_have_value('ping 127.0.0.1')
    pg.keyboard.press('Enter')
    expect(term_log).to_contain_text('127.0.0.1')
    pg.screenshot(path=str(OUT / 'v68-direct-cli.png'))

    # 5. Classic Lab `#guided` Console direct-click typing
    pg.goto(pg.url.split('#')[0] + '#guided')
    pg.wait_for_timeout(400)
    pg.locator('.guided-lab').get_by_role('button', name='Console', exact=True).click()
    cl_log = pg.get_by_role('log', name='Console output')
    cl_log.click(position={'x': 80, 'y': 30})
    pg.keyboard.type('show interfaces transceiver detail')
    expect(pg.locator('#command')).to_have_value('show interfaces transceiver detail')
    pg.keyboard.press('Enter')
    expect(cl_log).to_contain_text('10GBASE-LR')

    # 6. Phone 390x844 zero horizontal scroll
    pg.goto(pg.url.split('#')[0] + '#network')
    pg.wait_for_timeout(500)
    pg.set_viewport_size({'width': 390, 'height': 844})
    pg.wait_for_timeout(300)
    assert L.no_hscroll(), '390x844 phone must have zero horizontal scroll'
    assert not L.errors, L.errors
    pg.close()

    # 7. Sandboxed iframe (`<iframe sandbox="allow-scripts" srcdoc>`) check
    spg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    sb_errs = []; spg.on('pageerror', lambda e: sb_errs.append(str(e)))
    html_path = Path(os.environ.get('ATLAS_HTML') or (Path(__file__).resolve().parents[1] / 'network-atlas-uplink-pilot.html'))
    html_src = html_path.read_text(encoding='utf-8')
    spg.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    spg.goto('https://viewer.test/')
    spg.locator('iframe').evaluate('(f, s) => { f.srcdoc = s; }', html_src)
    fl = spg.frame_locator('iframe')
    expect(fl.locator('main.builder')).to_be_visible(timeout=20000)
    assert not sb_errs, sb_errs
    spg.close()
    b.close()

print('v68 Direct-Click CLI Terminal, Real-Life --More-- Pager & Synced Prompt Bar across desktop, 390px phone & sandbox: passed')
