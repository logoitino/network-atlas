"""v86: scan a network (Live Ops). The scan tab explains itself; a scan file becomes a map; a second scan says what changed; the
selected device says what the scan saw; the wiring stand-in says it is not real. Desktop, phone and dark."""
import json, os, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect
OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')) / 'v86'; OUT.mkdir(parents=True, exist_ok=True)
D = lambda n, name, **s: {'name': name, 'mgmtIp': f'192.168.1.{n}', 'seen': {'how': ['ping'], 'ports': [], 'services': [], 'id': f'd{n}', **s}}
def scan(at, devs):
    f = Path(tempfile.mkdtemp()) / 'network-scan.atlas-collector.json'
    f.write_text(json.dumps({'schema': 'network-atlas-collector-v1', 'collectedAt': at, 'source': 'range-scan', 'scan': {'range': '192.168.1.0/24', 'gateway': '192.168.1.1', 'seconds': 9}, 'devices': devs})); return str(f)
BASE = [D(1, 'Home Router', gateway=True, ports=[53, 80]), D(23, 'My Mac', self=True), D(40, 'Brother HL', ports=[631])]
ONE = scan('2026-12-31T20:00:00Z', BASE + [D(77, "Ian's old phone", privateAddress=True)]); TWO = scan('2027-01-01T20:00:00Z', BASE + [D(90, 'Living Room TV', ports=[8008])])

with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)
    dlg = pg.get_by_role('dialog', name='Live Ops: Discover & Map Network'); go = dlg.get_by_role('button', name='Map discovered network in Live Ops →')
    # 1. the scan tab: permission first, then three steps; the script is there and is the real one
    L.menu('File', 'Discover & map live network (Live Ops)…'); dlg.get_by_role('tab', name='3. Scan a Network').click()
    expect(dlg.locator('.lo-notice')).to_contain_text('Scan only a network that is yours'); expect(dlg.locator('.lo-steps > li')).to_have_count(3)
    with pg.expect_download() as dl: dlg.get_by_role('button', name='Download atlas-collector.py').click()
    s = Path(dl.value.path()).read_text(); compile(s, 'atlas-collector.py', 'exec'); assert s.startswith('#!/usr/bin/env python3') and 'def check_range' in s
    pg.screenshot(path=str(OUT / 'scan-tab.png'))
    # 2. the first scan: a map of four devices, and no claim about cables
    dlg.locator('.lo-steps input[type=file]').set_input_files(ONE); expect(dlg.locator('.lo-stats')).to_contain_text('4 devices'); expect(dlg.locator('.lo-stats')).to_contain_text('0 links seen')
    expect(dlg.locator('.lo-changes')).to_contain_text('No earlier scan'); expect(dlg.locator('.lo-warn')).to_contain_text('not the cables'); expect(dlg.locator('.lo-table')).to_contain_text('Printer'); go.click()
    bar = pg.get_by_role('region', name='Live Ops status'); expect(bar).to_contain_text('4 devices seen · 192.168.1.0/24'); pg.wait_for_timeout(900)
    assert pg.locator('svg.builder-diagram g[data-device]').count() == 5; assert pg.locator('.teach-toast').count() == 0, 'no lesson about cables nobody saw'
    # 3. a reload keeps it; a second scan is compared with it
    pg.wait_for_timeout(700); pg.reload(); expect(bar).to_contain_text('4 devices seen', timeout=15000)
    bar.get_by_role('button', name='Scan again').click(); dlg.locator('.lo-steps input[type=file]').set_input_files(TWO)
    ch = dlg.locator('.lo-changes'); expect(ch).to_contain_text('1 new, 1 missing'); expect(ch).to_contain_text('Living-Room-TV'); expect(ch).to_contain_text('Ians-old-phone'); pg.screenshot(path=str(OUT / 'compare.png'))
    # … or with a file, when the page could not keep the last one
    dlg.locator('.lo-changes input[type=file]').set_input_files(TWO); expect(ch).to_contain_text('Nothing changed'); go.click(); expect(bar).to_contain_text('4 devices seen'); pg.wait_for_timeout(900)
    # 4. the selected device says what was seen, and the stand-in says it is not real
    for name, words in (('Brother-HL', ('Printer', 'printing', 'only seen')), ('LAN-wiring-not-seen', ('Not a real device',))):
        L.select_device(name); pg.locator('.sel-toolbar button', has_text='Configure').first.click(); f = pg.get_by_role('note', name='From the scan'); expect(f).to_be_visible()
        for w in words: expect(f).to_contain_text(w)
    pg.screenshot(path=str(OUT / 'map.png')); assert not L.errors, L.errors; ctx.close()
    # 5. phone
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce'); pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000); pg.locator('.menu-burger').click(); L.menu('File', 'Discover & map live network (Live Ops)…')
    dlg = pg.get_by_role('dialog', name='Live Ops: Discover & Map Network'); dlg.get_by_role('tab', name='3. Scan a Network').click(); assert L.no_hscroll(); pg.screenshot(path=str(OUT / 'phone.png'))
    dlg.locator('.lo-steps input[type=file]').set_input_files(ONE); expect(dlg.locator('.lo-stats')).to_contain_text('4 devices'); assert L.no_hscroll(); dlg.get_by_role('button', name='Map discovered network in Live Ops →').click(); pg.wait_for_timeout(900); assert L.no_hscroll(); assert not L.errors, L.errors
    b.close()
print('network scan: steps, script, first map, reload, compare (board and file), what was seen, stand-in and phone: passed')
