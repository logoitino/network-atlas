"""Same device, same building across World, 3D bench, 2D map and DC racks.
Run with scripts/run-browser-suite.sh workspace-handoff from Terminal.app.
"""
import json, subprocess
from _legacy import launch, Lab, ROOT
from playwright.sync_api import sync_playwright, expect

board = json.loads(subprocess.check_output(['node', '--experimental-strip-types', str(ROOT/'tests/world-sites-board.ts')], text=True))
home = next(s for s in board['sites'] if s['name'] == 'Smith House')
dc = next(s for s in board['sites'] if s['name'] == 'DC-East')
board['sites'].insert(0, dict(dc, id='other-dc', name='DC-West', x=dc['x']+dc['w']+300, zones=[]))
pc = next(d for d in board['devices'] if d.get('site') == home['id'] and d['kind'] == 'workstation')
sw = next(d for d in board['devices'] if d.get('site') == dc['id'] and d.get('rack') and d['kind'] == 'switch')
board_json = json.dumps(board)

with sync_playwright() as p:
    browser = launch(p)
    for viewport in ({'width':1440,'height':900}, {'width':390,'height':844}):
        ctx = browser.new_context(viewport=viewport, reduced_motion='reduce')
        ctx.add_init_script('if(!sessionStorage.handoff){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board_json)+');sessionStorage.handoff="1";}')
        page = ctx.new_page(); lab = Lab(page)
        page.get_by_label('Workspace view', exact=True).select_option('3d')
        expect(page.get_by_label('Interactive 3D network topology')).to_be_visible(timeout=15000)
        page.evaluate("location.hash='datacenter'")
        page.wait_for_function("location.hash==='#datacenter'")
        page.get_by_label('Workspace view', exact=True).select_option('3d')
        expect(page.get_by_label('Orbitable rack preview')).to_be_visible(timeout=15000)
        page.evaluate("location.hash='world'")
        page.get_by_role('button', name='3D city', exact=True).click()
        expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
        crumb = page.get_by_role('navigation', name='You are here')
        for d, destination, title, canvas in ((pc,'Network Builder','Smith House','Interactive 3D network topology'),(sw,'Data Center','DC-East','Orbitable rack preview')):
            result = page.evaluate('id=>window.__atlasTour.focusDevice(id,{host:"3d-city"})', d['id'])
            assert result['ok'], result
            pin = page.locator(f'.w3d-pin[data-device-id="{d["id"]}"]')
            expect(pin).to_be_visible(timeout=15000)
            pin.focus(); pin.press('Enter')
            page.locator('.w3d-callout').get_by_role('button', name=f'Open in {destination}', exact=True).click()
            page.wait_for_function('path=>location.hash===path', arg='#datacenter' if destination == 'Data Center' else '#network', timeout=10000)
            expect(page.get_by_label('Workspace view', exact=True)).to_have_value('3d')
            expect(page.get_by_label(canvas)).to_be_visible(timeout=15000)
            expect(crumb).to_contain_text(title); expect(crumb).to_contain_text(d['name'])
            expect(page.locator('main.builder')).to_contain_text('1 device selected and framed', timeout=12000)
            expect(crumb).not_to_contain_text('DC-West')
            saved = next(x for x in lab.board()['devices'] if x['id'] == d['id'])
            assert (saved.get('site'), saved.get('zone')) == (d.get('site'), d.get('zone')), saved
            if destination == 'Network Builder':
                framed = lab.rig()
                # The old whole-bench refit ran at 700 ms even after a reduced-motion target snap.
                page.wait_for_timeout(900)
                settled = lab.rig()
                assert framed and settled and abs(framed['dist']-settled['dist']) < 0.01 and all(abs(a-b) < 0.01 for a,b in zip(framed['tgt'],settled['tgt'])), (framed,settled)
                page.get_by_label('Workspace view', exact=True).select_option('2d')
                expect(page.locator(f'[data-site-frame="{home["id"]}"]')).to_be_visible()
                expect(page.locator(f'svg.builder-diagram [data-device="{d["id"]}"]')).to_be_visible()
                expect(crumb).to_contain_text(d['name'])
            crumb.locator('.crumb-world button').click()
            expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
        if viewport['width'] == 1440:
            # Save a deliberately shifted DC camera, then open a house from 2D World.
            page.evaluate("location.hash='datacenter'")
            page.get_by_label('Workspace view', exact=True).select_option('2d')
            diagram = page.locator('svg.builder-diagram')
            expect(diagram).to_be_visible()
            page.wait_for_timeout(350)
            old = diagram.get_attribute('viewBox')
            bb = diagram.bounding_box(); assert bb, 'missing rack elevation bounds'
            page.mouse.move(bb['x'] + bb['width'] * .5, bb['y'] + bb['height'] * .5)
            page.mouse.wheel(0, -260)
            expect(diagram).not_to_have_attribute('viewBox', old, timeout=5000)
            saved_cam = diagram.get_attribute('viewBox')
            page.evaluate("location.hash='world'")
            page.get_by_role('button', name='2D map', exact=True).click()
            page.locator('.wv-site-label').filter(has_text='Smith House').first.click()
            page.locator('.wv-card').get_by_role('button', name='Open in Network Builder', exact=True).click()
            expect(crumb).to_contain_text('Smith House')
            expect(crumb.locator('.crumb-world button')).to_be_visible()
            page.evaluate("location.hash='datacenter'")
            expect(diagram).to_have_attribute('viewBox', saved_cam)
            page.wait_for_timeout(200) # past the former delayed rack refit
            expect(diagram).to_have_attribute('viewBox', saved_cam)
        assert lab.no_hscroll() and not lab.errors, lab.errors
        ctx.close()
    browser.close()
print('workspace-handoff: ok')
