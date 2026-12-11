"""Direct 3D rack moves: live cable/socket alignment, one saved drop, invalid target and Escape rollback.
Run after packaging: scripts/run-browser-suite.sh rackmanipulation camera3d chassis cords
"""
import json, math
from playwright.sync_api import sync_playwright
from _legacy import launch, Lab


def probe(page):
    return page.evaluate('window.__atlasRackDrag()')


def cable_aligned(p):
    assert p['cables'], 'moving cable is missing from the preview'
    for c in p['cables']:
        for end, socket in [('start', 'a'), ('end', 'b')]:
            assert math.dist(c[end], c[socket]) < 1e-5, f"{c['id']} {end} separated from its socket"


def begin(page, device):
    p = probe(page)
    body = next(d for d in p['devices'] if d['id'] == device)
    assert body.get('pick'), 'device body has no unobstructed grab point'
    page.mouse.move(body['pick']['x'], body['pick']['y'])
    page.mouse.down()
    assert probe(page)['grab'], 'body press did not grab the device'


def move(page, rack, unit):
    p = probe(page)
    target = next(t for t in p['targets'] if t['rack'] == rack and t['unit'] == unit)
    page.mouse.move(target['x'], target['y'], steps=12)
    page.wait_for_timeout(120)
    p = probe(page)
    assert p['grab'] and p['grab']['active'], 'device drag did not become active'
    return p


with sync_playwright() as p:
    browser = launch(p)
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    lab = Lab(page)
    board = lab.board()
    # Fresh workspaces are empty; use make()'s common defaults, without another model's optics or configuration.
    seed = {'power': True, 'vlan': 1, 'disabled': []}
    sw = dict(seed, id='rack-switch', name='Rack switch', kind='switch', modelKey='c9300-48p', rack='rack-a', unit=6, disabled=[], x=200, y=150)
    server = dict(seed, id='rack-server', name='Rack server', kind='server', modelKey='r660', rack='rack-a', unit=2, disabled=[], x=500, y=150)
    for d in [sw, server]:
        d.pop('reference', None)
        d.pop('stackOn', None)
        d.pop('stackBackplane', None)
    board.update(devices=[sw, server], racks=[{'id': 'rack-a', 'name': 'Rack A', 'units': 12}, {'id': 'rack-b', 'name': 'Rack B', 'units': 12}], cables=[{'id': 'connected', 'a': {'device': sw['id'], 'port': 'Cu1'}, 'b': {'device': server['id'], 'port': 'Cu1'}, 'media': 'copper', 'type': 'cat6-ethernet'}], serviceCables=[])
    pdu = dict(seed, id='rack-pdu', name='Rack PDU', kind='power', modelKey='pdu-1u-c13c19', rack='rack-a', unit=1, x=700, y=150)
    for key in ['reference', 'stackOn', 'stackBackplane']:
        pdu.pop(key, None)
    board['devices'].append(pdu)
    board['serviceCables'] = [{'id': 'feed', 'a': {'device': sw['id'], 'port': 'Pwr1'}, 'b': {'device': pdu['id'], 'port': 'Out1'}, 'media': 'power', 'type': 'pwr-c15-c14'}]
    page.evaluate("b=>localStorage.setItem('network-atlas-builder-v1',JSON.stringify(b))", board)
    page.reload()
    page.wait_for_selector('main.builder')
    page.wait_for_function("ids => { const b=JSON.parse(localStorage.getItem('network-atlas-builder-v1')||'null'); return b?.devices.length===ids.length && ids.every(id=>b.devices.some(d=>d.id===id)); }", arg=[d['id'] for d in board['devices']])
    page.get_by_role('button', name='Data Center', exact=True).first.click()
    lab.tools(False)
    lab.view('3d')
    page.wait_for_function('Boolean(window.__atlasRackDrag)')
    page.wait_for_timeout(1300)
    before = lab.board()

    begin(page, sw['id'])
    preview = move(page, 'rack-a', 9)
    assert preview['grab']['drop'] == {'rack': 'rack-a', 'unit': 9}
    assert not preview['grab']['issue']
    cable_aligned(preview)
    assert lab.board() == before, 'preview wrote the saved board before release'
    page.mouse.up()
    page.wait_for_timeout(900)
    assert lab.dev('Rack switch')['unit'] == 9
    assert lab.board()['serviceCables'] == before['serviceCables']
    assert lab.board()['cables'] == before['cables'], 'move changed cable endpoints'

    saved = lab.board()
    begin(page, sw['id'])
    preview = move(page, 'rack-a', 2)
    assert preview['grab']['issue'], 'occupied U was not rejected'
    page.mouse.up()
    page.wait_for_timeout(700)
    assert lab.board() == saved, 'invalid target changed the board'

    begin(page, sw['id'])
    preview = move(page, 'rack-b', 7)
    cable_aligned(preview)
    page.keyboard.press('Escape')
    page.mouse.up()
    page.wait_for_timeout(700)
    assert lab.board() == saved, 'Escape failed to restore the original placement'

    begin(page, sw['id'])
    preview = move(page, 'rack-b', 7)
    assert not preview['grab']['issue']
    page.mouse.up()
    page.wait_for_timeout(900)
    assert lab.dev('Rack switch')['rack'] == 'rack-b'
    assert lab.board()['serviceCables'] == before['serviceCables']
    assert lab.board()['cables'] == before['cables']
    assert not lab.errors, lab.errors
    browser.close()
print('3D rack: live cable alignment, valid move, occupied-U rollback, Escape and rack-to-rack move: passed')
