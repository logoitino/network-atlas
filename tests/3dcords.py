"""3D console socket selection, label, replug refusal, unplug and reconnect.
Run from Terminal after packaging: scripts/run-browser-suite.sh 3dcords rackmanipulation camera3d cords
"""
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, Lab


def socket(page, device, port):
    for face in ['Front view', 'Rear view']:
        page.locator('.viewcube').get_by_role('button', name=face, exact=True).evaluate('e=>e.click()')
        page.wait_for_timeout(1000)
        points = page.evaluate('window.__atlas3dPorts?.()||[]')
        point = next((p for p in points if p['device'] == device and p['port'] == port and p['visible']), None)
        if point:
            return point
    raise AssertionError(f'{device} {port} has no visible service socket')


def tap(page, device, port):
    q = socket(page, device, port)
    page.mouse.click(q['x'], q['y'])
    page.wait_for_timeout(600)


with sync_playwright() as p:
    browser = launch(p)
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
    lab = Lab(page)
    board = lab.board()
    # Fresh workspaces are empty; use make()'s common defaults, without another model's optics or configuration.
    seed = {'power': True, 'vlan': 1, 'disabled': []}
    sw = dict(seed, id='console-sw', name='Console switch', kind='switch', modelKey='c9300-48p', rack='', unit=1, x=220, y=160)
    pc = dict(seed, id='console-pc', name='Console laptop', kind='workstation', rack='', unit=1, x=650, y=160)
    for d in [sw, pc]:
        for key in ['reference', 'stackOn', 'stackBackplane', 'zeroU']:
            d.pop(key, None)
    pc.pop('modelKey', None)
    original = {'id': 'console-cord', 'a': {'device': sw['id'], 'port': 'Con1'}, 'b': {'device': pc['id'], 'port': 'Usb1'}, 'media': 'console', 'type': 'console-rollover', 'lengthM': 2.4}
    board.update(devices=[sw, pc], racks=[], cables=[], serviceCables=[original])
    page.evaluate("b=>localStorage.setItem('network-atlas-builder-v1',JSON.stringify(b))", board)
    page.reload()
    page.wait_for_selector('main.builder')
    page.wait_for_function("ids => { const b=JSON.parse(localStorage.getItem('network-atlas-builder-v1')||'null'); return b?.devices.length===ids.length && ids.every(id=>b.devices.some(d=>d.id===id)); }", arg=[d['id'] for d in board['devices']])
    assert lab.board()['serviceCables'][0]['lengthM'] == 2.4, 'reload lost the measured console-cord length'
    lab.tools(False)
    lab.view('3d')
    page.wait_for_function('Boolean(window.__atlas3dPorts)')
    page.wait_for_timeout(1500)
    tap(page, sw['id'], 'Con1')
    card = page.locator('.cable-card.pc-pinned')
    expect(card).to_be_visible()
    expect(card).to_contain_text('Connected')
    expect(card).to_contain_text('Console laptop')
    card.get_by_role('textbox',name='Cable label',exact=True).fill('Console lead')
    card.get_by_role('button', name='Save', exact=True).click()
    page.wait_for_timeout(700)
    assert lab.board()['serviceCables'][0]['label'] == 'Console lead'
    card.get_by_role('button', name='Re-plug B…', exact=True).click()
    saved = lab.board()
    tap(page, sw['id'], 'Cu1')
    assert lab.board() == saved, 'incompatible replug changed the board'
    expect(card.get_by_role('button', name='Re-plug B…', exact=True)).to_have_attribute('aria-pressed', 'true')
    card.get_by_role('button', name='Re-plug B…', exact=True).click()
    # A selected cord can be pulled out and the remaining end stays carried in the scene.
    card.get_by_role('button', name='Unplug A', exact=True).click()
    page.wait_for_timeout(900)
    assert not lab.board()['serviceCables']
    assert lab.board()['cables'] == [], 'console cord entered the data plane'
    tap(page, sw['id'], 'Con1')
    page.wait_for_timeout(900)
    cords = lab.board()['serviceCables']
    assert len(cords) == 1
    assert cords[0]['id'] == original['id']
    assert cords[0]['label'] == 'Console lead'
    assert cords[0]['lengthM'] == 2.4
    assert {(cords[0][end]['device'], cords[0][end]['port']) for end in ['a', 'b']} == {(original[end]['device'], original[end]['port']) for end in ['a', 'b']}
    assert lab.board()['cables'] == []
    tap(page, sw['id'], 'Con1')
    expect(card).to_be_visible()
    expect(card).to_contain_text('Connected')
    page.keyboard.press('Escape')
    expect(card).to_have_count(0)
    page.reload()
    page.wait_for_selector('main.builder')
    restored = lab.board()['serviceCables'][0]
    assert restored['id'] == original['id']
    assert restored['label'] == 'Console lead'
    assert restored['lengthM'] == 2.4, 'reload lost the reconnected cord length'
    assert not lab.errors, lab.errors
    browser.close()
print('3D console: socket picks select cord, unplug carries far end, reconnect stays service-only: passed')
