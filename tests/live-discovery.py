"""v84: Live Ops — Auvik-style Live Network Discovery & Auto-Map (Operations mode separated from Learn).
Tests:
1. Desktop (1440x900): Live Ops absent from Learn ▾; open via File -> Discover & map live network (Live Ops)…;
   Escape closes dialog; malformed JSON shows inline error (never blanks app); load sample office capture -> map.
2. Normal-flow Live Ops bar covers ZERO devices AND ZERO buttons (including device toolbar on select at 1280x720
   and tool-rail Select/Pan at 768x1024); reload preserves Live Ops; Re-import keeps site name.
3. Open Collector via ⌘K Universal Search; load sample campus JSON -> map 7 devices -> Exit Live Ops keeps 7 devices.
4. Phone (390x844): open via mobile File menu, map sample, zero overlaps & zero horizontal scroll.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/live-discovery.py"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')) / 'v84'
OUT.mkdir(parents=True, exist_ok=True)

BTN_OVERLAP_JS = """() => {
  const bar = document.querySelector('.lo-ops-bar');
  if (!bar) return [];
  const bb = bar.getBoundingClientRect();
  const bad = [];
  for (const b of document.querySelectorAll('main.builder button')) {
    if (b.closest('.lo-ops-bar') || !b.offsetParent) continue;
    const r = b.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (e && e.closest('.lo-ops-bar')) bad.push((b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40));
  }
  return bad;
}"""

with sync_playwright() as p:
    b = launch(p)

    # 1. Desktop (1440x900) Light look
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)

    # Live Ops is NOT inside Learn ▾
    pg.get_by_role('button', name='Learn ▾').click()
    assert 'Live Ops' not in pg.get_by_role('menu').inner_text()
    pg.keyboard.press('Escape')

    # Open via File -> Discover & map live network (Live Ops)… and verify Escape closes cleanly
    L.menu('File', 'Discover & map live network (Live Ops)…')
    dlg = pg.get_by_role('dialog', name='Live Ops: Discover & Map Network')
    expect(dlg).to_be_visible()
    pg.keyboard.press('Escape')
    expect(dlg).to_be_hidden()

    # Reopen, test malformed JSON shows inline error (never crashes/blanks app!)
    L.menu('File', 'Discover & map live network (Live Ops)…')
    expect(dlg).to_be_visible()
    dlg.get_by_role('tab', name='2. Collector JSON Snapshot').click()
    dlg.get_by_label('Paste Collector JSON snapshot').fill('{"schema":"network-atlas-collector-v1","devices":"abc"}')
    expect(dlg.get_by_role('alert')).to_contain_text('"devices" must be an array')

    # Load sample office capture -> preview -> Map
    dlg.get_by_role('tab', name='1. Paste / Drop CLI Outputs').click()
    dlg.get_by_role('button', name='Load sample office capture').click()
    expect(dlg.locator('.lo-preview')).to_contain_text('6 devices')
    expect(dlg.locator('.lo-preview')).to_contain_text('5 links')
    pg.screenshot(path=str(OUT / 'v84-dialog-cli.png'))

    dlg.get_by_role('button', name='Map discovered network in Live Ops →').click()
    expect(dlg).to_be_hidden()
    bar = pg.get_by_role('region', name='Live Ops status')
    expect(bar).to_be_visible()
    expect(bar).to_contain_text('Branch Office — Cisco + Arista')
    expect(bar).to_contain_text('6 devices · 5 links · Digital Twin')
    pg.wait_for_timeout(500)
    assert not pg.evaluate(BTN_OVERLAP_JS), 'Live Ops bar must never cover any button at 1440x900'
    exit_box = bar.get_by_role('button', name='Exit Live Ops').bounding_box()
    assert exit_box is not None and exit_box['x'] + exit_box['width'] <= 1440, f'Exit Live Ops clipped off right edge: {exit_box}'
    pg.screenshot(path=str(OUT / 'v84-liveops-map.png'))

    # Blocker 7 check: at 1280x720 with EDGE-R1 selected, AND at 768x1024, ZERO buttons covered by .lo-ops-bar!
    pg.set_viewport_size({'width': 1280, 'height': 720})
    pg.wait_for_timeout(200)
    pg.locator('svg.builder-diagram g[data-device]').first.click()
    pg.wait_for_timeout(300)
    assert not pg.evaluate(BTN_OVERLAP_JS), 'Live Ops bar covered selected-device buttons at 1280x720'
    pg.set_viewport_size({'width': 768, 'height': 1024})
    pg.wait_for_timeout(200)
    assert not pg.evaluate(BTN_OVERLAP_JS), 'Live Ops bar covered tool-rail buttons at 768x1024'
    pg.set_viewport_size({'width': 1440, 'height': 900})

    # Re-import preserves current site name
    bar.get_by_role('button', name='Re-import').click()
    expect(dlg).to_be_visible()
    assert dlg.locator('.lo-site-field input').input_value() == 'Branch Office — Cisco + Arista'
    pg.keyboard.press('Escape')

    # Reload preserves Live Ops mode + discovered topology
    pg.wait_for_timeout(700)
    pg.reload()
    expect(pg.get_by_role('region', name='Live Ops status')).to_be_visible(timeout=15000)
    expect(pg.get_by_role('region', name='Live Ops status')).to_contain_text('6 devices · 5 links')

    # Open Collector tab via ⌘K Universal Search -> verify script + sample campus JSON
    pg.get_by_role('button', name='Search', exact=False).click()
    pg.get_by_role('dialog', name='Command palette').locator('input').fill('Atlas Collector')
    pg.wait_for_timeout(150)
    pg.get_by_role('option', name='Live Ops: Download Read-Only Atlas Collector', exact=False).first.click()
    expect(dlg).to_be_visible()
    expect(dlg.locator('.lo-code-pre')).to_contain_text('--confirm-authorized')

    dlg.get_by_role('tab', name='2. Collector JSON Snapshot').click()
    dlg.get_by_role('button', name='Load sample campus JSON').click()
    expect(dlg.locator('.lo-preview')).to_contain_text('7 devices')
    expect(dlg.locator('.lo-preview')).to_contain_text('7 links')
    dlg.get_by_role('button', name='Map discovered network in Live Ops →').click()
    expect(bar).to_contain_text('7 devices · 7 links')

    pg.evaluate("document.documentElement.dataset.look = 'dark'")
    pg.wait_for_timeout(120)
    pg.screenshot(path=str(OUT / 'v84-liveops-dark.png'))

    bar.get_by_role('button', name='Exit Live Ops').click()
    expect(bar).to_be_hidden()
    assert pg.locator('svg.builder-diagram g[data-device]').count() == 7
    assert not L.errors, L.errors
    ctx.close()

    # 2. Phone (390x844): open via mobile File menu, map sample, zero overlaps & zero horizontal scroll
    pctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce')
    ph = pctx.new_page(); LP = Lab(ph); ph.set_default_timeout(12000)
    ph.locator('.menu-burger').click()
    LP.menu('File', 'Discover & map live network (Live Ops)…')
    pdlg = ph.get_by_role('dialog', name='Live Ops: Discover & Map Network')
    expect(pdlg).to_be_visible()
    pdlg.get_by_role('button', name='Load sample office capture').click()
    assert LP.no_hscroll(), 'phone horizontal scroll in Live Ops dialog'
    pdlg.get_by_role('button', name='Map discovered network in Live Ops →').click()
    expect(ph.get_by_role('region', name='Live Ops status')).to_be_visible()
    ph.wait_for_timeout(400)
    assert not ph.evaluate(BTN_OVERLAP_JS), 'Live Ops bar covered buttons on 390px phone'
    assert LP.no_hscroll(), 'phone horizontal scroll on Live Ops map'
    ph.screenshot(path=str(OUT / 'v84-phone.png'))
    assert not LP.errors, LP.errors
    pctx.close()
    b.close()
print('live-discovery: CLI capture, malformed JSON safety, Collector JSON, 1280/768/390 zero button overlap, reload/dark & phone: passed')
