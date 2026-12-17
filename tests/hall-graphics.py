"""Hall visual regression: ATLAS_HTML=<offline build> HALL_SHOTS=<output directory> python3 tests/hall-graphics.py."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from _legacy import ARGS, Lab


def main():
    out = Path(os.environ.get('HALL_SHOTS', '/tmp/atlas-hall'))
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE', '/usr/bin/chromium-browser'), args=ARGS)
        pg = b.new_page(viewport={'width': 1550, 'height': 1000}, reduced_motion='reduce')
        lab = Lab(pg, 'datacenter')
        lab.view('floor')
        lab.button('Build data center').click()
        pg.locator('svg.dc-svg g.dc-cab').first.wait_for()
        pg.locator('.dc-seg.dc-dim button', has_text='3D').first.click()
        host = pg.locator('.dc3-host')
        canvas = host.locator('canvas')
        bar = pg.locator('.dc3-bar')
        def snap(name, button=None):
            if button:
                bar.get_by_role('button', name=button, exact=True).click()
            pg.wait_for_function("document.querySelector('.dc3-host')?.__dc3d?.stats.calls > 0")
            pg.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
            canvas.screenshot(path=out / (name + '.png'))
            stats = host.evaluate('''e=>{const {scene,stats}=e.__dc3d, maps=new Set();let contacts=0;
              scene.traverseVisible(o=>{const m=o.material;if(m?.map?.name)maps.add(m.map.name);
                if(m?.map?.name==='hall-contact')contacts++});
              return {...stats,maps:[...maps],contacts}}''')
            print(name, stats, flush=True)
            assert stats['tris'] > 100 and stats['pr'] > 0
            return stats
        orbit = snap('orbit', 'Plain')
        heat = snap('heat', 'Inlet heat')
        assert host.evaluate("e=>!!e.__dc3d.scene.getObjectByName('inlet heat')")
        ir = snap('ir', 'IR thermography')
        assert host.evaluate('e=>!e.__dc3d.scene.environment') and not ir['contacts']
        tray = snap('tray', 'Tray fill')
        bar.get_by_role('button', name='Plain', exact=True).click()
        walk = snap('walk', 'Walk')
        canvas.focus()
        pos = host.evaluate('e=>e.__dc3d.walker.x')
        pg.keyboard.press('w')
        assert host.evaluate('e=>e.__dc3d.walker.x') > pos
        snap('aisle')
        pg.keyboard.press('q'); pg.keyboard.press('q')
        snap('turn')
        assert host.evaluate('e=>!!e.__dc3d.detailRack()'), 'nearest cabinet opens when facing the row'
        for view in (orbit, heat, tray, walk):
            assert 'hall-floor' in view['maps'] and view['contacts'], 'missing floor finish or contact shading'
            assert {'hall-panel', 'hall-door'} <= set(view['maps'])
            assert view['contacts'] <= 12, 'contact meshes should merge by chunk, not draw per cabinet'
        assert not set(ir['maps']).intersection({'hall-floor', 'hall-door', 'hall-panel', 'hall-contact'})
        bar.get_by_role('button', name='Orbit', exact=True).click()
        bar.get_by_role('button', name='Watch it get built', exact=True).click()
        slider = pg.get_by_label('Build timeline')
        slider.fill('2')
        pg.wait_for_function('''()=>{const d=document.querySelector('.dc3-host').__dc3d;let visible=0;
            d.scene.traverseVisible(o=>{if(o.userData.slot)visible++});return d.stats.merged===0 && !visible}''')
        assert host.evaluate('''e=>{let racks=0;e.__dc3d.scene.traverse(o=>{if(o.userData.slot){
          if(o.visible || !o.children.some(x=>x.material?.map?.name==='hall-contact'))throw Error('detached shadow');racks++}});return racks>0}''')
        slider.fill('9')
        pg.wait_for_function('''()=>{let visible=0;document.querySelector('.dc3-host').__dc3d.scene.traverseVisible(o=>{if(o.userData.slot)visible++});return visible>0}''')
        assert not lab.errors, lab.errors
        b.close()


if __name__ == '__main__':
    main()
