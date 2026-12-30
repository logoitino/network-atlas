"""v80: Multi-Brand Live Bootcamp Bench (Cisco CCNA 200-301, Arista ACE-A, Juniper JNCIA-Junos, HPE Aruba ACSA).
Tests:
1. Open Live Bootcamp Bench from Learn ▾, filter by each brand (Cisco, Arista, Juniper, HPE Aruba).
2. Launch Cisco CCNA from Module 1 -> all devices live on rack, run CORE-SW1 commands via Commands tab,
   Load & tweak onto CORE-SW2, reload page and confirm board.bootcamp + progress survive reload.
3. Jump straight to Module 7 (HSRP Gateway Redundancy), apply Module 7, run Verify tab -> both
   PC-1->SRV-1 and CORE-SW1-off HSRP failover turn green (2/2).
4. Switch brand via ⇄ to Juniper JNCIA-Junos starting at Module 7 (VRRP) -> confirm real Junos `set`
   commands in Commands tab and live VRRP failover green (2/2).
5. Phone (390x844): open Live Bootcamp Bench via mobile menu, start Cisco CCNA, zero horizontal scroll.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/bootcamp-bench.py"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')) / 'v80'
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    b = launch(p)

    # 1. Desktop (1440x900): Open Live Bootcamp Bench from Learn ▾ and verify brand filter pills
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)
    pg.get_by_role('button', name='Learn ▾').click()
    pg.get_by_role('menuitem', name='Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba').click()
    lobby = pg.get_by_role('region', name='Live Bootcamp Bench')
    expect(lobby).to_be_visible()
    for txt in ['Cisco CCNA 200-301', 'Arista ACE-A', 'Juniper JNCIA-Junos', 'HPE Aruba ACSA']:
        assert txt in lobby.inner_text(), f'Missing {txt} in bootcamp lobby'
    pg.screenshot(path=str(OUT / 'v80-lobby.png'))

    # Filter to Cisco specifically -> only Cisco card shows
    lobby.get_by_role('button', name='Cisco (CCNA)').click()
    assert len(lobby.locator('.bc-card').all()) == 1
    assert 'Cisco CCNA 200-301' in lobby.locator('.bc-card').inner_text()

    # 2. Launch Cisco CCNA from Module 1 -> persistent 11-device rack + instructor panel
    lobby.get_by_role('button', name='Start Cisco CCNA 200-301 Live Bootcamp').click()
    panel = pg.locator('aside.bc-panel')
    expect(panel).to_be_visible()
    pg.wait_for_timeout(600)
    assert '1. Cisco IOS CLI, Hostnames & SSH Hardening' in panel.inner_text()
    assert '0/6' in panel.inner_text()
    # Blocker 1 check: EVERY one of the 11 network/host devices MUST sit clear of BootcampPanel (never hidden under it!)
    pbox = panel.bounding_box()
    assert pbox is not None
    covered = pg.evaluate('''(pb) => {
      const names = new Set(['ISP','R1','R2','CORE-SW1','CORE-SW2','ACC-SW1','ACC-SW2','SRV-1','PC-1','PC-2','PC-3']);
      const bad = [];
      for (const g of document.querySelectorAll('svg.builder-diagram g.device-node')) {
        const lbl = (g.textContent || '').trim();
        const hit = [...names].find(n => lbl.includes(n));
        if (!hit) continue;
        const r = g.getBoundingClientRect();
        const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
        if (cx >= pb.x && cx <= pb.x + pb.width && cy >= pb.y && cy <= pb.y + pb.height) bad.push([hit, r.x, r.y, pb.x, pb.y]);
      }
      return bad;
    }''', pbox)
    assert not covered, f'Devices hidden under BootcampPanel at 1440x900: {covered}'
    pg.screenshot(path=str(OUT / 'v80-cisco-mod1.png'))

    # Configure CORE-SW1 via Apply device, then click Load & tweak from CORE-SW1 onto CORE-SW2
    c1_card = panel.locator('.bc-task').filter(has_text='Configure CORE-SW1 by hand')
    c1_card.get_by_role('button', name='Apply device').click()
    pg.wait_for_timeout(300)
    assert '1/6' in panel.inner_text()
    c2_card = panel.locator('.bc-task').filter(has_text='Load & tweak CORE-SW1 → CORE-SW2')
    c2_card.get_by_role('button', name='Load & tweak from CORE-SW1').click()
    pg.wait_for_timeout(300)
    dock = pg.locator('.bottom-dock')
    expect(dock.locator('.cli-paste-area')).to_be_visible()
    expect(dock.locator('.cli-clone-warn')).to_be_visible()
    ta = dock.get_by_label('Paste commands, one per line')
    ta.fill(ta.input_value().replace('hostname CORE-SW1', 'hostname CORE-SW2'))
    pg.wait_for_timeout(200)
    expect(dock.locator('.cli-clone-ok')).to_be_visible()
    dock.get_by_role('button', name='Run lines').click()
    pg.wait_for_timeout(400)
    assert '2/6' in panel.inner_text()

    # Blocker 2 check: Close panel with ×, reopen Live Bootcamp Bench, and click Resume without losing 2/6 progress!
    panel.get_by_role('button', name='Close bootcamp panel').click()
    expect(panel).to_be_hidden()
    pg.get_by_role('button', name='Learn ▾').click()
    pg.get_by_role('menuitem', name='Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba').click()
    expect(lobby).to_be_visible()
    lobby.get_by_role('button', name='Resume active bootcamp (keep my rack)').click()
    expect(panel).to_be_visible()
    assert '2/6' in panel.inner_text()

    # Zoom-preservation check: zooming in, folding, and unfolding BootcampPanel MUST keep the learner's chosen zoom!
    svg_box = pg.locator('svg.builder-diagram').bounding_box()
    assert svg_box is not None
    pg.mouse.move(svg_box['x'] + svg_box['width'] * 0.35, svg_box['y'] + svg_box['height'] * 0.5)
    pg.keyboard.down('Control')
    for _ in range(4):
        pg.mouse.wheel(0, -180)
        pg.wait_for_timeout(60)
    pg.keyboard.up('Control')
    pg.wait_for_function("()=>!document.querySelector('.builder-diagram.cam-live')", timeout=5000)
    pg.wait_for_timeout(150)
    vb_before = pg.locator('svg.builder-diagram').get_attribute('viewBox')
    panel.get_by_role('button', name='Fold bootcamp panel').click()
    pg.wait_for_timeout(250)
    pg.locator('aside.bc-panel.is-folded button').click()
    pg.wait_for_timeout(450)
    vb_after = pg.locator('svg.builder-diagram').get_attribute('viewBox')
    assert vb_before == vb_after, f'Fold/unfold threw away learner zoom: {vb_before} -> {vb_after}'

    # Reload page -> Bootcamp track + Module 1 + 2/6 progress MUST survive reload!
    pg.wait_for_timeout(700)
    pg.reload()
    expect(pg.locator('aside.bc-panel')).to_be_visible(timeout=15000)
    assert '2/6' in pg.locator('aside.bc-panel').inner_text()

    # 3. Jump to Module 7 (HSRP) with baseline 1-6 pre-configured -> apply Module 7 -> Verify 2/2 green!
    panel = pg.locator('aside.bc-panel')
    panel.locator('.bc-stepper button').nth(6).click()
    pg.wait_for_timeout(200)
    panel.get_by_role('button', name='Load baseline 1–6').click()
    pg.wait_for_timeout(400)
    assert '7. HSRP Gateway Redundancy & Live Failover' in panel.inner_text()
    panel.get_by_role('button', name='Apply module').click()
    pg.wait_for_timeout(400)
    panel.get_by_role('tab', name='Verify', exact=False).click()
    pg.wait_for_timeout(300)
    assert '2/2' in panel.inner_text(), panel.inner_text()
    pg.screenshot(path=str(OUT / 'v80-cisco-hsrp-verify.png'))

    # 4. Switch brand via ⇄ to Juniper JNCIA-Junos starting directly at Module 7 (VRRP)
    panel.get_by_role('button', name='Switch bootcamp brand').click()
    expect(lobby).to_be_visible()
    lobby.get_by_role('button', name='Juniper (JNCIA)').click()
    lobby.get_by_label('Juniper JNCIA-Junos Live Bootcamp: starting module').select_option('6')
    lobby.get_by_role('button', name='Start Juniper JNCIA-Junos Live Bootcamp').click()
    expect(panel).to_be_visible()
    assert 'juniper · jncia-junos' in panel.inner_text().lower(), panel.inner_text()
    panel.get_by_role('tab', name='Commands').click()
    expect(panel.locator('.dcv')).to_be_visible()
    assert 'set interfaces irb' in panel.locator('.dcv').inner_text()
    pg.screenshot(path=str(OUT / 'v80-juniper-commands.png'))
    panel.get_by_role('tab', name='Learn & Build').click()
    panel.get_by_role('button', name='Apply module').click()
    pg.wait_for_timeout(350)
    panel.get_by_role('tab', name='Verify', exact=False).click()
    pg.wait_for_timeout(300)
    assert '2/2' in panel.inner_text(), panel.inner_text()
    assert not L.errors, L.errors
    ctx.close()

    # 5. Phone (390x844): open via mobile menu, start Cisco CCNA, zero horizontal scroll
    pctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce')
    ph = pctx.new_page(); LP = Lab(ph); ph.set_default_timeout(12000)
    ph.locator('.menu-burger').click()
    LP.menu('Learn', 'Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba…')
    expect(ph.get_by_role('region', name='Live Bootcamp Bench')).to_be_visible()
    assert LP.no_hscroll(), 'phone horizontal scroll in BootcampLobby'
    ph.get_by_role('button', name='Start Cisco CCNA 200-301 Live Bootcamp').click()
    expect(ph.locator('aside.bc-panel')).to_be_visible()
    assert LP.no_hscroll(), 'phone horizontal scroll in BootcampPanel'
    ph.screenshot(path=str(OUT / 'v80-phone.png'))
    assert not LP.errors, LP.errors
    pctx.close()
    b.close()
print('bootcamp-bench: multi-brand lobby, Cisco CCNA CLI/clone/reload/HSRP failover, Juniper JNCIA Commands/VRRP failover & 390px phone: passed')
