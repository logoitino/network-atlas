"""v78: Unified Real-world builds library (Learn ▾ -> Real-world builds), full explained per-device Commands tab
on both Real Places (Bank/Hospital/Airport) and How-To guides (SD-WAN), Hands-on "Build from scratch" mode on
Downtown bank, and "Load & tweak from another device" inside the bottom CLI's Paste config strip with live
duplicate hostname/IP conflict warnings. Desktop (1440x900) and phone (390x844).
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/real-world-builds.py"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright, expect

OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')) / 'v78'
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    b = launch(p)

    # 1. Open Real-world builds from top-bar Learn ▾ menu; verify 3D Buildings + SD-WAN live together
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)
    pg.get_by_role('button', name='Learn ▾').click()
    pg.get_by_role('menuitem', name='Real-world builds & how-to guides — Bank, Airport, SD-WAN…').click()
    lib = pg.get_by_role('region', name='How-to guides')
    expect(lib).to_be_visible()
    assert 'Build a network for a bank' in lib.inner_text()
    assert 'Build a network for an airport' in lib.inner_text()
    assert 'SD-WAN' in lib.inner_text()
    pg.screenshot(path=str(OUT / 'v78-library.png'))

    # 2. Launch Downtown bank in "Build from scratch" hands-on mode -> stages unconfigured server room on 2D map
    lib.get_by_role('button', name='Build Downtown bank from scratch').click()
    plc = pg.locator('.place-host')
    expect(plc).to_be_visible()
    expect(plc.locator('.plc-tasks')).to_be_visible()
    assert 'Configure EDGE-1 by hand' in plc.inner_text()
    assert 'Clone EDGE-1 → EDGE-2 and tweak' in plc.inner_text()
    assert '0/4' in plc.locator('.plc-tasks-head').inner_text()
    # Wait for autosave, then reload -> Quick tour toggle MUST actually switch out of Build from scratch and back cleanly
    pg.wait_for_timeout(700)
    pg.reload()
    expect(pg.locator('.place-host .plc-tasks')).to_be_visible(timeout=15000)
    assert '0/4' in pg.locator('.place-host .plc-tasks-head').inner_text()
    pg.locator('.place-host .plc-mode').get_by_role('button', name='Quick tour').click()
    expect(pg.locator('.place-host .plc-tasks')).to_be_hidden()
    pg.locator('.place-host .plc-mode').get_by_role('button', name='Build from scratch').click()
    expect(pg.locator('.place-host .plc-tasks')).to_be_visible()
    pg.screenshot(path=str(OUT / 'v78-bank-handson.png'))

    # 3. Inspect EDGE-1's full explained Commands tab and run its sections via the Commands tab / CLI
    plc.get_by_role('tab', name='Commands').click()
    dcv = plc.locator('.dcv')
    expect(dcv).to_be_visible()
    assert '1. Identity, routing & management' in dcv.inner_text()
    assert 'What this' not in dcv.inner_text()  # clean callout prose, no boilerplate heading
    assert 'Sets this device\'s name to EDGE-1' in dcv.inner_text()
    assert 'is not a command this' not in dcv.inner_text()
    pg.screenshot(path=str(OUT / 'v78-bank-commands.png'))

    # Configure EDGE-1 using the Build tab -> Apply device (simulating finishing Device #1), then test Load & tweak onto EDGE-2
    plc.get_by_role('tab', name='Build').click()
    edge1_card = plc.locator('.plc-task').filter(has_text='Configure EDGE-1 by hand')
    edge1_card.get_by_role('button', name='Apply device').click()
    pg.wait_for_timeout(400)
    assert '1/4' in plc.locator('.plc-tasks-head').inner_text()
    assert '✓ Configure EDGE-1 by hand' in edge1_card.inner_text()

    # 4. Click "Load & tweak from EDGE-1" on EDGE-2 -> opens EDGE-2 in bottom CLI with Paste config pre-loaded + conflict checks
    edge2_card = plc.locator('.plc-task').filter(has_text='Clone EDGE-1 → EDGE-2')
    edge2_card.get_by_role('button', name='Load & tweak from EDGE-1').click()
    pg.wait_for_timeout(500)
    dock = pg.locator('.bottom-dock')
    expect(dock.locator('.cli-paste-area')).to_be_visible()
    ta = dock.get_by_label('Paste commands, one per line')
    assert 'hostname EDGE-1' in ta.input_value()
    # Conflict warning pill must flag unchanged hostname & duplicate IPs from EDGE-1
    warn_btn = dock.locator('.cli-clone-warn')
    expect(warn_btn).to_be_visible()
    warn_btn.click()
    pop = dock.locator('.cli-clone-pop')
    expect(pop).to_be_visible()
    pop_txt = pop.inner_text()
    assert 'EDGE-1' in pop_txt and 'already used by EDGE-1' in pop_txt, pop_txt
    # Verify checklist popover sits strictly between paste textarea and command line (never covering either or overflowing window) across 1440x900, 1440x800 and 1366x768!
    for vw, vh in [(1440, 900), (1440, 800), (1366, 768)]:
        pg.set_viewport_size({'width': vw, 'height': vh})
        pg.wait_for_timeout(150)
        ta_box = ta.bounding_box()
        pop_box = pop.bounding_box()
        foot_box = dock.locator('.cd-foot').bounding_box()
        assert ta_box and pop_box and foot_box, (vw, vh, ta_box, pop_box, foot_box)
        assert pop_box['y'] >= ta_box['y'] + ta_box['height'] - 1, (vw, vh, 'covers textarea', ta_box, pop_box)
        assert pop_box['y'] + pop_box['height'] <= foot_box['y'] + 1, (vw, vh, 'covers command line', pop_box, foot_box)
        assert pop_box['y'] + pop_box['height'] <= vh, (vw, vh, 'overflows window', pop_box)
    pg.set_viewport_size({'width': 1440, 'height': 900})
    pg.wait_for_timeout(150)
    pg.screenshot(path=str(OUT / 'v78-clone-tweak.png'))
    # Close the tweaks drawer, tweak the config to EDGE-2's values (including backup OSPF cost 100), verify conflict clears, and Run lines
    pop.get_by_role('button', name='Close checklist').click()
    tweaked = (
        ta.input_value()
        .replace('hostname EDGE-1', 'hostname EDGE-2')
        .replace('10.254.20.1', '10.254.20.2')
        .replace('198.51.100.2', '198.51.100.6')
        .replace('198.51.100.1', '198.51.100.5')
        .replace('10.242.0.0 255.255.255.254', '10.242.0.4 255.255.255.254\n ip ospf cost 100')
        .replace('10.242.0.2 255.255.255.254', '10.242.0.6 255.255.255.254\n ip ospf cost 100')
    )
    ta.fill(tweaked)
    pg.wait_for_timeout(250)
    expect(dock.locator('.cli-clone-ok')).to_be_visible()
    dock.get_by_role('button', name='Run lines').click()
    pg.wait_for_timeout(600)
    assert '2/4' in plc.locator('.plc-tasks-head').inner_text(), plc.locator('.plc-tasks-head').inner_text()
    assert '✓ Clone EDGE-1 → EDGE-2' in edge2_card.inner_text()

    # 4b. Stage next -> reload again (must NOT lose workspace with "One of these ports already has a cable.")
    plc.locator('.plc-acts button.primary').click()
    pg.wait_for_timeout(800)
    pg.reload()
    expect(pg.locator('.place-host .plc-tasks')).to_be_visible(timeout=15000)
    assert 'could not be opened' not in pg.locator('body').inner_text()

    # 4c. Side-panel CLI Load & tweak: warnings button must NOT be covered and Run lines must stay inside 1440x900 viewport
    L.menu('View', 'CLI', 'In the side panel')
    pg.wait_for_timeout(300)
    plc.locator('.plc-task').filter(has_text='Clone CORE-1 → CORE-2').get_by_role('button', name='Open CORE-2 CLI').click()
    pg.wait_for_timeout(300)
    side = pg.locator('.dock-inspector')
    side.get_by_role('button', name='Paste config').click()
    side.get_by_label('Load config from another device').select_option(label='EDGE-1 (router · 29 lines)')
    pg.wait_for_timeout(200)
    swarn = side.locator('.cli-clone-warn')
    expect(swarn).to_be_visible()
    srun = side.get_by_role('button', name='Run lines')
    expect(srun).to_be_visible()
    wb, tb, rb = swarn.bounding_box(), side.get_by_label('Paste commands, one per line').bounding_box(), srun.bounding_box()
    assert wb and tb and rb and wb['y'] + wb['height'] <= tb['y'] + 2 and rb['y'] + rb['height'] <= 900, (wb, tb, rb)
    L.menu('View', 'CLI', 'At the bottom')
    pg.wait_for_timeout(250)

    # 5. Open SD-WAN branch How-To guide, switch to BR1-FW and run section 1 (enable secret) then section 2 cleanly
    pg.get_by_role('button', name='Learn ▾').click()
    pg.get_by_role('menuitem', name='Real-world builds & how-to guides — Bank, Airport, SD-WAN…').click()
    expect(lib).to_be_visible()
    lib.get_by_role('button', name='Start Branch with dual ISPs (SD-WAN pattern)').click()
    g2 = pg.locator('aside.guide2')
    expect(g2).to_be_visible(timeout=15000)
    g2.get_by_role('tab', name='Commands', exact=False).click()
    expect(g2.locator('.dcv')).to_be_visible()
    assert len(g2.locator('.dcv-sec').all()) >= 1
    assert 'is not a command this' not in g2.locator('.dcv').inner_text()
    g2.locator('.dcv-pill', has_text='BR1-FW').click()
    pg.wait_for_timeout(200)
    run_btns = g2.locator('.dcv-sec-acts button', has_text='Run section on BR1-FW')
    run_btns.nth(0).click(); pg.wait_for_timeout(350)
    run_btns.nth(1).click(); pg.wait_for_timeout(350)
    cli_txt = pg.locator('.bottom-dock .live-cli-log').inner_text()
    assert '% Invalid' not in cli_txt and 'Bad secrets' not in cli_txt, cli_txt[-300:]
    pg.screenshot(path=str(OUT / 'v78-sdwan-commands.png'))

    # 5b. Open the brand-new 4-Site Remote WAN Ring from Real-world builds, verify it is featured, configure SITEA-RTR, then Load & tweak onto SITEB-RTR!
    pg.get_by_role('button', name='Learn ▾').click()
    pg.get_by_role('menuitem', name='Real-world builds & how-to guides — Bank, Airport, SD-WAN…').click()
    expect(lib).to_be_visible()
    assert '4-Site Remote WAN Ring' in lib.inner_text()
    lib.get_by_role('button', name='Start 4-Site Remote WAN Ring (OSPF failover)').click()
    g2 = pg.locator('aside.guide2')
    expect(g2).to_be_visible(timeout=15000)
    g2.get_by_role('tab', name='Commands', exact=False).click()
    expect(g2.locator('.dcv')).to_be_visible()
    # Run SITEA-RTR's identity & routing sections so SITEA-RTR is configured on the live board
    g2.locator('.dcv-pill', has_text='SITEA-RTR').click()
    pg.wait_for_timeout(150)
    for btn in g2.locator('.dcv-sec-acts button', has_text='Run section on SITEA-RTR').all():
        btn.click(); pg.wait_for_timeout(200)
    # Switch to SITEB-RTR -> Load & tweak from SITEA-RTR must appear and flag hostname + IP + Site B OSPF subnet!
    g2.locator('.dcv-pill', has_text='SITEB-RTR').click()
    pg.wait_for_timeout(200)
    clone_btn = g2.get_by_role('button', name='Load & tweak from SITEA-RTR')
    expect(clone_btn).to_be_visible()
    clone_btn.click()
    pg.wait_for_timeout(300)
    dock = pg.locator('.bottom-dock')
    expect(dock.locator('.cli-clone-warn')).to_be_visible()
    dock.locator('.cli-clone-warn').click()
    pg.wait_for_timeout(150)
    pop_txt = dock.locator('.cli-clone-pop').inner_text()
    assert 'SITEA-RTR' in pop_txt and 'SITEB-RTR' in pop_txt and '10.52.0.0' in pop_txt, pop_txt
    pg.screenshot(path=str(OUT / 'v79-remote-ring.png'))
    assert not L.errors, L.errors
    ctx.close()

    # 6. Phone check (390x844): Real-world builds opens cleanly with no horizontal scroll
    pctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce')
    ph = pctx.new_page(); LP = Lab(ph); ph.set_default_timeout(12000)
    ph.locator('.menu-burger').click()
    LP.learn('Real-world builds')
    expect(ph.get_by_role('region', name='How-to guides')).to_be_visible()
    assert LP.no_hscroll(), 'phone horizontal scroll in Real-world builds'
    ph.get_by_role('button', name='Build Downtown bank from scratch').click()
    expect(ph.locator('.place-host')).to_be_visible()
    ph.locator('.place-host').get_by_role('tab', name='Commands').click()
    expect(ph.locator('.place-host .dcv')).to_be_visible()
    assert LP.no_hscroll(), 'phone horizontal scroll in Place Commands tab'
    ph.screenshot(path=str(OUT / 'v78-phone-commands.png'))
    assert not LP.errors, LP.errors
    pctx.close()
    b.close()
print('real-world-builds: unified library, Bank hands-on rollout, explained Commands tab, Load & tweak conflict checks, SD-WAN Commands & 390px phone: passed')
