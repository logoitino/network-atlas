"""v36 field instruments in context: right-click a cable → Test with ▸ (filtered by media), results in the dock's
"Test & tools" tab, one instrument at a time. Certify a copper run (PASS); crimp a split pair → the certifier FAILs on NEXT;
undo restores PASS; the OTDR on a fibre run shows its events."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

def ctx_test(pg, cable_id, tool):
    pg.locator(f'[data-cable="{cable_id}"]').first.dispatch_event('contextmenu', {'clientX': 600, 'clientY': 400, 'bubbles': True})
    pg.locator('.menu-list').last.get_by_role('menuitem', name='Test with').click()
    items = pg.locator('.menu-list').last.inner_text()
    pg.locator('.menu-list').last.get_by_role('menuitem', name=tool).click()
    return items

with sync_playwright() as p:
    b = launch(p); pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); L = Lab(pg); pg.set_default_timeout(10000)
    L.load('Campus core / access'); pg.wait_for_timeout(1000)
    cables = L.board()['cables']
    cu = next(c for c in cables if c.get('media') == 'copper'); fo = next(c for c in cables if c.get('media') == 'fiber')

    # copper menu lists copper tools only (no OTDR); the certifier opens with this run pre-filled and PASSes
    items = ctx_test(pg, cu['id'], 'Cable certifier')
    assert 'OTDR' not in items and 'Crimp' in items, items
    cert = pg.get_by_role('region', name='Cable certifier'); expect(cert).to_be_visible()
    assert cert.locator('select').first.input_value() == cu['id']
    cert.get_by_role('button', name='Autotest').click(); expect(cert.locator('.instr-verdict')).to_have_text('PASS')

    # crimp a split pair at end A (undoable board edit) → the certifier fails on NEXT
    tools = pg.get_by_role('group', name='Instruments'); tools.get_by_role('button', name='Crimp & punch-down').click()
    cr = pg.get_by_role('region', name='Crimp & punch-down'); expect(cert).to_have_count(0)  # one instrument at a time
    cr.get_by_label('Workmanship').select_option('split'); cr.get_by_role('button', name='Terminate').click()
    tools.get_by_role('button', name='Cable certifier').click(); cert = pg.get_by_role('region', name='Cable certifier')
    cert.get_by_role('button', name='Autotest').click(); expect(cert.locator('.instr-verdict')).to_contain_text('FAIL')
    bad = cert.locator('.instr-table tr.bad').all_inner_texts(); assert any('NEXT' in r for r in bad), bad
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(300)
    cert.get_by_role('button', name='Autotest').click(); expect(cert.locator('.instr-verdict')).to_have_text('PASS')

    # fibre run: OTDR draws a trace and lists events
    items = ctx_test(pg, fo['id'], 'OTDR')
    assert 'Cable certifier' not in items and 'Visual fault locator' in items, items
    otdr = pg.get_by_role('region', name='OTDR'); expect(otdr.locator('svg.instr-trace')).to_be_visible()
    n = otdr.locator('.instr-table tbody tr').count(); assert n >= 2, f'OTDR events: {n}'
    assert not L.errors, L.errors
    b.close()
print('Instruments: Test with ▸ by media, certifier PASS, split pair → FAIL NEXT, undo, OTDR events: passed')
