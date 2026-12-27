"""Working-on links and the desktop layout in Chromium: the device library docked left, the "You are here" trail never under
the workspace buttons, every open panel naming its device with a matching accent on the map, hover in both directions,
click-to-show, the Learn ▸ Take the guided tour placement beside the library, layout following the window until
the learner places the tray, no ring over the Assistant, and phone width."""
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch

def rect(pg, sel):
    return pg.evaluate("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height,r:r.right,b:r.bottom}}", sel)

def overlap(a, b):
    return a['x'] < b['r'] and b['x'] < a['r'] and a['y'] < b['b'] and b['y'] < a['b']

with sync_playwright() as p:
    browser = launch(p)
    for w in (1440, 1280, 1180):
        pg = browser.new_page(viewport={'width': w, 'height': 860}, reduced_motion='reduce'); pg.set_default_timeout(8000)
        L = Lab(pg); L.load('Inter-VLAN routing'); pg.wait_for_timeout(500)
        tray = rect(pg, '.ws-tray.ws-dock.edge-left'); assert tray and tray['x'] < 2, (w, tray)
        L.select_device('SW1'); pg.wait_for_timeout(300)
        # the trail lives in the workspace bar's own slot and never covers a workspace button
        trail = rect(pg, 'main.builder .hud-context')
        buttons = [rect(pg, f'nav.workspaces > button:nth-of-type({i})') for i in range(1, 9)]
        assert not any(b and trail and trail['w'] > 0 and overlap(trail, b) for b in buttons), (w, trail)
        assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), w
        if w == 1180:  # utilities that grow (a long project name, an exam pill) squeeze the slot: the trail hides, never slides under a button
            pg.add_style_tag(content='nav.workspaces .ws-context-slot{max-width:120px}'); pg.wait_for_timeout(400)
            expect(pg.locator('main.builder .hud-context.is-cramped')).to_have_count(1)
            assert not pg.locator('main.builder .hud-context').is_visible()
        pg.close()

    pg = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg.set_default_timeout(8000)
    pg.add_init_script("localStorage.setItem('atlas.cli.place','side')")  # the CLI in the side panel with a second console: the arrangement before v77 (cli-dock.py covers the default)
    L = Lab(pg); L.load('Inter-VLAN routing'); pg.wait_for_timeout(500)
    # until the learner places the tray it follows the window: bottom when narrow, back to the left when wide again
    pg.set_viewport_size({'width': 1100, 'height': 900}); pg.wait_for_timeout(400); assert rect(pg, '.ws-tray.ws-dock.edge-bottom'), rect(pg, '.ws-tray')
    pg.set_viewport_size({'width': 1440, 'height': 900}); pg.wait_for_timeout(400); assert rect(pg, '.ws-tray.ws-dock.edge-left'), rect(pg, '.ws-tray')
    L.menu('View', 'Workspace', 'Dock tray bottom'); pg.wait_for_timeout(300)
    pg.set_viewport_size({'width': 1300, 'height': 900}); pg.wait_for_timeout(300); pg.set_viewport_size({'width': 1440, 'height': 900}); pg.wait_for_timeout(400)
    assert rect(pg, '.ws-tray.ws-dock.edge-bottom'), 'a tray the learner placed stays put'
    L.menu('View', 'Workspace', 'Reset layout'); pg.wait_for_timeout(400); assert rect(pg, '.ws-tray.ws-dock.edge-left')
    expect(pg.locator('.work-link')).to_have_count(0)
    L.select_device('SW1')
    pg.locator('.sel-toolbar button', has_text='Configure').first.click()
    ring = pg.locator('.work-link[data-link-device="sw"]')
    expect(ring).to_have_count(1); expect(ring.locator('.work-link-tag')).to_have_text('Configure')
    chip = pg.locator('.ws-inspector .ws-grip .link-chip'); expect(chip).to_have_text('SW1')
    expect(pg.locator('.ws-inspector.is-linked')).to_have_count(1)
    # the ring hugs the device drawing and stays inside the map
    dev = rect(pg, 'svg.builder-diagram [data-device="sw"] > [role=button]'); rr = rect(pg, '.work-link[data-link-device="sw"]'); m = rect(pg, '.map-stage')
    assert rr['x'] <= dev['x'] and rr['r'] >= dev['r'] and rr['x'] >= m['x'] - 8, (rr, dev, m)
    # hover the chip → the device lights up; hover the device → the chip lights up
    chip.hover()
    expect(pg.locator('.work-link.is-hot')).to_have_count(1)
    pg.mouse.move(5, 500); expect(pg.locator('.work-link.is-hot')).to_have_count(0)
    pg.get_by_role('button', name='Select SW1', exact=True).hover(position={'x': 6, 'y': pg.get_by_role('button', name='Select SW1', exact=True).bounding_box()['height'] / 2}); pg.wait_for_timeout(400)
    expect(pg.locator('.link-chip.is-hot')).to_have_count(1)
    # the CLI takes the Configure slot; the bottom-dock console adds its own teal tag and chip
    pg.get_by_role('tab', name='CLI', exact=False).first.click()
    expect(ring.locator('.work-link-tag')).to_have_text('CLI')
    pg.keyboard.press('Control+j'); pg.locator('.bottom-dock').get_by_role('tab', name='Console').click()
    expect(ring.locator('.work-link-tag b')).to_have_count(2); expect(ring.locator('.work-link-tag')).to_have_text('CLIConsole')
    expect(pg.locator('.bottom-dock.is-linked .bd-link .link-chip')).to_have_text('SW1')
    expect(pg.locator('.bottom-dock .bd-tabs [role=tab]').first).to_be_visible()
    assert pg.evaluate("[...document.querySelectorAll('.bottom-dock .bd-tabs [role=tab]')].every(t=>t.getBoundingClientRect().height<40)"), 'dock tabs stay on one line'
    # the ring never paints over a panel that covers the map (the Assistant here): sample where they overlap
    assert pg.evaluate("getComputedStyle(document.querySelector('.work-links')).zIndex") == '8'
    pg.get_by_role('button', name='Select SW1', exact=True).focus(); pg.keyboard.press('l'); pg.wait_for_timeout(500)
    asst = pg.get_by_role('region', name='Assistant')
    if asst.count():
        hit = pg.evaluate("""()=>{const a=document.querySelector('[role=region][aria-label=Assistant]').getBoundingClientRect();
          for(const w of document.querySelectorAll('.work-link')){w.style.pointerEvents='auto';const r=w.getBoundingClientRect();
            const x=Math.max(a.left,r.left)+3,y=Math.max(a.top,r.top)+3;if(x<Math.min(a.right,r.right)&&y<Math.min(a.bottom,r.bottom)){const e=document.elementFromPoint(x,y);w.style.pointerEvents='';return e&&e.closest('.work-links')?'ring':'panel';}w.style.pointerEvents='';}
          return 'apart';}""")
        assert hit in ('panel', 'apart'), hit
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # selecting another device moves the links with it; closing the panels removes them
    L.select_device('R1'); pg.wait_for_timeout(400)
    expect(pg.locator('.work-link[data-link-device="r1"]')).to_have_count(1); expect(ring).to_have_count(0)
    pg.locator('.bottom-dock').get_by_role('button', name='Close the bottom dock').click()
    pg.get_by_role('button', name='Close inspector').click(); pg.wait_for_timeout(300)
    expect(pg.locator('.work-link')).to_have_count(0)
    # Learn ▸ Take the guided tour; its library step sits beside the left library, not over it
    L.menu('Learn', 'Take the guided tour')
    tour = pg.get_by_role('dialog', name='Guided tour'); expect(tour).to_be_visible()
    pg.get_by_role('button', name='Next', exact=False).click(); pg.wait_for_timeout(200)
    card = rect(pg, '.tour-card'); t = rect(pg, 'section.device-tray')
    assert card['x'] >= t['r'] - 2, (card, t)
    pg.keyboard.press('Escape')
    assert not L.errors, L.errors
    pg.close()

    pg = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    L = Lab(pg); pg.wait_for_timeout(500)
    assert pg.locator('.ws-grip').count() == 0 and L.no_hscroll()
    assert not L.errors, L.errors
    browser.close()
print('Work links: left library default at 1440/1280/1180, trail never under buttons, Configure/CLI/Console tags + chips, hover both ways, follow and clear, tour placement, phone: passed')
