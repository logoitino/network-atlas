"""v72: moving a fitted cable in the 3D view with Manual fitting on: an empty cage asks for its module first, the move then finishes, and the cable
keeps its id and label. Same for a cable end that was unplugged and is carried to an empty cage."""
import re
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, Lab

CALL = """([name,args])=>{const c=document.querySelector('canvas'),el=[c,c.parentElement].find(e=>Object.keys(e).some(k=>k.startsWith('__reactFiber')));let r=el[Object.keys(el).find(k=>k.startsWith('__reactFiber'))];while(r.return)r=r.return;
 /* from the root's current tree: a DOM node may point at the previous render */
 const st=[r.stateNode.current];while(st.length){const f=st.pop();if(!f)continue;const m=f.memoizedProps;if(m&&typeof m.onCableClick==='function'&&typeof m[name]==='function'){m[name](...args);return true;}st.push(f.sibling,f.child);}return false;}"""

def bench(pg):
    mate = pg.get_by_role('button', name='Mate it'); expect(mate).to_be_visible()
    for _ in range(6):
        if mate.is_enabled(): break
        cl = pg.get_by_role('button', name='Clean', exact=True)
        (cl if cl.is_enabled() else pg.get_by_role('button', name=re.compile(r'^Inspect( again)?$'))).click(); pg.wait_for_timeout(1200)
    mate.click(); pg.wait_for_function("()=>!document.querySelector('[class*=dnd-swap]')", timeout=15000)

with sync_playwright() as p:
    b = launch(p); pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg.set_default_timeout(10000); L = Lab(pg)
    def seed(mode):
        bd = L.board(); base = {'power': True, 'vlan': 1, 'disabled': [], 'kind': 'switch', 'modelKey': 'c9300-48p', 'rack': '', 'unit': 1, 'y': 160}
        bd.update(devices=[dict(base, id='sw1', name='SW1', x=220, optics={'Fo1': 'LR', 'Fo2': 'empty'}), dict(base, id='sw2', name='SW2', x=700, optics={'Fo1': 'LR', 'Fo2': 'empty'})], racks=[], serviceCables=[],
                  cables=[{'id': 'c1', 'a': {'device': 'sw1', 'port': 'Fo1'}, 'b': {'device': 'sw2', 'port': 'Fo1'}, 'media': 'fiber', 'type': 'os2-lc-lc', 'label': 'UPLINK-A'}])
        pg.evaluate("([b,m])=>{localStorage.setItem('network-atlas-builder-v1',JSON.stringify(b));localStorage.setItem('atlas.fitMode',m);}", [bd, mode])
        pg.reload(); pg.wait_for_selector('main.builder'); L.tools(False); L.view('3d'); pg.wait_for_function('Boolean(window.__atlas3dPorts)'); pg.wait_for_timeout(1500)
        assert pg.evaluate(CALL, ['onCableClick', ['c1', {'x': 600, 'y': 300}]]); pg.wait_for_timeout(500)
    pk, card = pg.locator('.module-picker'), pg.locator('.cable-card.pc-pinned')
    opt = lambda d, q: next(x for x in L.board()['devices'] if x['id'] == d)['optics'].get(q)
    # re-plug end A
    seed('manual'); card.get_by_role('button', name='Re-plug A…').click(); pg.wait_for_timeout(800); pg.evaluate(CALL, ['onPort', ['sw1', 'Fo2']]); expect(pk).to_contain_text('empty SFP+ cage')
    pg.wait_for_timeout(500); assert opt('sw1', 'Fo2') == 'empty' and L.board()['cables'][0]['a']['port'] == 'Fo1', 'nothing moves or seats by itself'
    pk.get_by_role('button', name='Fit 10GBASE-LR').click(); bench(pg); pk.get_by_role('button', name=re.compile('^Plug OS2')).click(); expect(pk).to_have_count(0); pg.wait_for_timeout(700)
    c = L.board()['cables']; assert len(c) == 1 and c[0]['id'] == 'c1' and c[0]['label'] == 'UPLINK-A' and c[0]['a']['port'] == 'Fo2', c
    # unplug end B, carry it to an empty cage
    seed('manual'); card.get_by_role('button', name='Unplug B').click(); pg.wait_for_timeout(500); pg.evaluate(CALL, ['onPort', ['sw2', 'Fo2']]); expect(pk).to_contain_text('SW2')
    pk.get_by_role('button', name='Fit 10GBASE-LR').click(); bench(pg); pk.get_by_role('button', name=re.compile('^Plug OS2')).click(); expect(pk).to_have_count(0); pg.wait_for_timeout(700)
    c = L.board()['cables']; assert len(c) == 1 and c[0]['id'] == 'c1' and c[0]['label'] == 'UPLINK-A' and c[0]['b']['port'] == 'Fo2', c
    # Automatic is unchanged: the move happens at once and seats the module
    seed('auto'); card.get_by_role('button', name='Re-plug A…').click(); pg.wait_for_timeout(800); pg.evaluate(CALL, ['onPort', ['sw1', 'Fo2']]); pg.wait_for_timeout(900); expect(pk).to_have_count(0)
    assert opt('sw1', 'Fo2') == 'LR' and L.board()['cables'][0]['a']['port'] == 'Fo2'
    # following the suggestion at both ends gives a working link: a generic part would trip the switch's vendor lock
    bd = L.board(); sw = dict(bd['devices'][0]); sw.pop('optics', None)
    bd.update(devices=[dict(sw, id='c95', name='C95', modelKey='c9500-48y4c', x=220, y=160), dict(sw, id='srv', name='SRV', kind='server', modelKey='r660', x=700, y=160)], cables=[])
    pg.evaluate("b=>{localStorage.setItem('network-atlas-builder-v1',JSON.stringify(b));localStorage.setItem('atlas.fitMode','manual');}", bd); pg.reload(); pg.wait_for_selector('main.builder'); L.view('2d') if L.page.get_by_label('Workspace view', exact=True).input_value() != '2d' else None; pg.wait_for_timeout(1500)
    def at(e): r = pg.locator(f'[data-port="{e}"] .port-hit').first.bounding_box(); return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
    (x, y), (u, v) = at('c95:Fo45'), at('srv:Fo1'); pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 20, y + 20, steps=4); pg.mouse.move(u, v, steps=12); pg.mouse.up(); expect(pk).to_be_visible()
    assert 'GEN-' not in pk.inner_text()
    for _ in range(2): pk.locator('.mp-best .mp-main').click(); bench(pg); pk.locator('.mp-seated .mp-main').click(); pg.wait_for_timeout(700)
    bd = L.board(); assert len(bd['cables']) == 1 and not any(d.get('opticPn') for d in bd['devices']), bd['cables']
    pg.mouse.click(*at('c95:Fo45')); pg.wait_for_timeout(700); txt = pg.locator('main.builder').inner_text(); assert 'Carrier up' in txt and 'err-disabled' not in txt and 'GEN-QSA28-25G-SR ·' not in txt
    assert not L.errors, L.errors; b.close()
print('v72 re-plug and carried cable in Manual keep module order, id and label: passed')
