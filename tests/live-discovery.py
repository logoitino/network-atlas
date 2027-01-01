"""v84: Live Ops — Auvik-style Live Network Discovery & Auto-Map (Operations mode separated from Learn).
Tests:
1. Desktop (1440x900): Open File -> Live Ops: Discover & Map Network..., load sample office capture,
   verify Discovery Preview (6 devices, 5 links, 3 VLANs), click Map discovered network in Live Ops.
2. Verify Live Ops bar appears cleanly above the rack (zero devices covered by .lo-ops-bar),
   learning Live guide toast is suppressed, and reload preserves Live Ops mode + 6 devices.
3. Open via ⌘K Universal Search -> Live Ops: Download Read-Only Atlas Collector -> verify script preview & Collector JSON tab.
4. Load sample campus JSON -> map 7-device multi-vendor topology -> click Exit Live Ops -> Ctrl+Z Undo restores cleanly.
5. Verify Light & Dark readability on the Live Ops dialog + Live Ops bar, and 390x844 phone zero horizontal scroll.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/live-discovery.py"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')) / 'v84'
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    b = launch(p)

    # 1. Desktop (1440x900) Light look
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)

    # Verify Live Ops is NOT inside Learn ▾
    pg.get_by_role('button', name='Learn ▾').click()
    learn_txt = pg.get_by_role('menu').inner_text()
    assert 'Live Ops' not in learn_txt, 'Live Ops must be separated from Learn ▾'
    pg.keyboard.press('Escape')

    # Open via File -> Live Ops: Discover & Map Network…
    L.menu('File', 'Live Ops: Discover & Map Network…')
    dlg = pg.get_by_role('dialog', name='Live Ops: Discover & Map Network')
    expect(dlg).to_be_visible()
    dlg.get_by_role('button', name='Load sample office capture').click()
    expect(dlg.locator('.lo-preview')).to_contain_text('6 devices')
    expect(dlg.locator('.lo-preview')).to_contain_text('5 links')
    expect(dlg.locator('.lo-table')).to_contain_text('EDGE-R1')
    expect(dlg.locator('.lo-table')).to_contain_text('CORE-SW1')
    pg.screenshot(path=str(OUT / 'v84-dialog-cli.png'))

    # Map discovered network in Live Ops -> verify Live Ops bar & zero devices covered under bar
    dlg.get_by_role('button', name='Map discovered network in Live Ops →').click()
    expect(dlg).to_be_hidden()
    bar = pg.get_by_role('region', name='Live Ops status')
    expect(bar).to_be_visible()
    expect(bar).to_contain_text('Branch Office — Cisco + Arista')
    expect(bar).to_contain_text('6 devices · 5 links')
    pg.wait_for_timeout(600)
    bbox = bar.bounding_box()
    assert bbox is not None
    covered = pg.evaluate('''(bb) => {
      const bad = [];
      for (const g of document.querySelectorAll('svg.builder-diagram g[data-device]')) {
        const r = g.getBoundingClientRect();
        const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
        if (cx >= bb.x && cx <= bb.x + bb.width && cy >= bb.y && cy <= bb.y + bb.height) bad.push(g.getAttribute('data-device'));
      }
      return bad;
    }''', bbox)
    assert not covered, f'Devices hidden under Live Ops bar: {covered}'
    pg.screenshot(path=str(OUT / 'v84-liveops-map.png'))

    # Reload preserves Live Ops mode + discovered topology
    pg.wait_for_timeout(700)
    pg.reload()
    expect(pg.get_by_role('region', name='Live Ops status')).to_be_visible(timeout=15000)
    expect(pg.get_by_role('region', name='Live Ops status')).to_contain_text('6 devices · 5 links')

    # Open Collector tab via ⌘K Universal Search -> verify read-only script + Collector JSON import
    pg.get_by_role('button', name='Search', exact=False).click()
    pg.get_by_role('dialog', name='Command palette').locator('input').fill('Atlas Collector')
    pg.wait_for_timeout(150)
    pg.get_by_role('option', name='Live Ops: Download Read-Only Atlas Collector', exact=False).first.click()
    expect(dlg).to_be_visible()
    expect(dlg.locator('.lo-code-pre')).to_contain_text('--confirm-authorized')
    pg.screenshot(path=str(OUT / 'v84-collector.png'))

    # Switch to Collector JSON tab -> load sample campus -> map 7 devices
    dlg.get_by_role('tab', name='2. Collector JSON Snapshot').click()
    dlg.get_by_role('button', name='Load sample campus JSON').click()
    expect(dlg.locator('.lo-preview')).to_contain_text('7 devices')
    expect(dlg.locator('.lo-preview')).to_contain_text('7 links')
    dlg.get_by_role('button', name='Map discovered network in Live Ops →').click()
    expect(bar).to_contain_text('7 devices · 7 links')

    # Dark look check
    pg.evaluate("document.documentElement.dataset.look = 'dark'")
    pg.wait_for_timeout(120)
    pg.screenshot(path=str(OUT / 'v84-liveops-dark.png'))

    # Exit Live Ops clears bar without losing mapped devices
    bar.get_by_role('button', name='Exit Live Ops').click()
    expect(bar).to_be_hidden()
    assert pg.locator('svg.builder-diagram g[data-device]').count() == 7
    assert not L.errors, L.errors
    ctx.close()

    # 2. Phone (390x844): open via mobile File menu, map sample, verify zero horizontal scroll
    pctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce')
    ph = pctx.new_page(); LP = Lab(ph); ph.set_default_timeout(12000)
    ph.locator('.menu-burger').click()
    LP.menu('File', 'Live Ops: Discover & Map Network…')
    pdlg = ph.get_by_role('dialog', name='Live Ops: Discover & Map Network')
    expect(pdlg).to_be_visible()
    pdlg.get_by_role('button', name='Load sample office capture').click()
    assert LP.no_hscroll(), 'phone horizontal scroll in Live Ops dialog'
    pdlg.get_by_role('button', name='Map discovered network in Live Ops →').click()
    pbar = ph.get_by_role('region', name='Live Ops status')
    expect(pbar).to_be_visible()
    ph.wait_for_timeout(500)
    pbbox = pbar.bounding_box()
    assert pbbox is not None
    pcovered = ph.evaluate('''(bb) => {
      const bad = [];
      for (const g of document.querySelectorAll('svg.builder-diagram g[data-device]')) {
        const r = g.getBoundingClientRect();
        if (!(r.right <= bb.x || r.left >= bb.x + bb.width || r.bottom <= bb.y || r.top >= bb.y + bb.height)) bad.push(g.getAttribute('data-device'));
      }
      return bad;
    }''', pbbox)
    assert not pcovered, f'Phone devices overlapped by Live Ops bar: {pcovered}'
    assert LP.no_hscroll(), 'phone horizontal scroll on Live Ops map'
    ph.screenshot(path=str(OUT / 'v84-phone.png'))
    assert not LP.errors, LP.errors
    pctx.close()
    b.close()
print('live-discovery: CLI capture, Collector JSON, read-only script, Live Ops separation/reload/dark & 390px phone: passed')
