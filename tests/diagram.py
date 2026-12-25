"""v39 Diagram view (browser): View ▸ Diagram (and the header select) shows a white logical diagram of the board —
Cisco-style symbols, port pills at both ends with addresses, subnet labels on routed links, a port-channel ring, SVI /
VIP callouts and role tags, host address / gateway / VLAN lines, a VLAN legend and filter, the IP plan table; dragging a
device persists in board.diagramLayout and Auto-arrange clears it; clicking a device opens Configure; SVG / PNG export;
the design pack includes diagram.svg."""
import os, re, sys, io, zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def diagram_zoom(pg, notches=4):
    """Port names, trunk VLANs and host details appear in the Diagram once it is zoomed in (the panel says so)."""
    box = pg.locator('.dg-host').bounding_box(); pg.mouse.move(box['x'] + box['width'] * .5, box['y'] + box['height'] * .45)
    for _ in range(notches):
        if pg.locator('svg.diagram-svg [data-pill]').count(): break
        pg.mouse.wheel(0, -120); pg.wait_for_timeout(500)
    expect(pg.locator('svg.diagram-svg [data-pill]').first).to_be_attached()

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}, accept_downloads=True); L = Lab(pg); pg.set_default_timeout(8000)
        pg.evaluate("localStorage.removeItem('atlas.diagram.layers')")
        L.load('Dual ISP · HSRP · EtherChannel campus'); pg.wait_for_timeout(900)
        L.menu('View', 'Diagram (logical, printable)'); pg.wait_for_timeout(1200)
        svg = pg.locator('svg.diagram-svg'); expect(svg).to_be_visible()
        assert pg.get_by_label('Workspace view', exact=True).input_value() == 'diagram'
        bd = L.board(); shown = bd['devices']
        assert svg.locator('[data-dev]').count() == len(shown), (svg.locator('[data-dev]').count(), len(shown))
        # symbols: routers, L3 switches, switches, PCs, a server and clouds
        for icon in ['router', 'l3switch', 'switch', 'pc', 'server', 'cloud']:
            assert svg.locator(f'use[href="#dg-{icon}"]').count() > 0, icon
        hint = pg.locator('.dg-hint', has_text='Zoom in for port names'); expect(hint).to_have_count(1); diagram_zoom(pg); expect(hint).to_have_count(0)
        text = svg.inner_text() if False else pg.evaluate("document.querySelector('svg.diagram-svg').textContent")
        # addressing is the centrepiece: subnets on routed links, interface host parts in pills, SVIs + VIPs, host addresses
        assert re.search(r'\b\d+\.\d+\.\d+\.0/\d+\b', text), 'subnet labels'
        assert 'SVI' in text and 'VIP' in text and 'active' in text and 'standby' in text, 'SVI / HSRP callouts'
        assert re.search(r'Gi\d+/\d+(/\d+)? · \.\d+', text), 'port pill with host part'
        assert re.search(r'VLAN \d+ · A-SW\d', text), 'host VLAN via its access switch'
        assert 'NAT' in text and '8.8.8.8' in text, 'NAT and ISP addresses'
        assert svg.locator('ellipse[stroke="#d62828"]').count() >= 2, 'port-channel ring'
        # pills do not overlap each other
        boxes = pg.evaluate("[...document.querySelectorAll('svg.diagram-svg [data-pill] rect')].map(r=>{const b=r.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom]})")
        hits = sum(1 for i in range(len(boxes)) for j in range(i + 1, len(boxes)) if boxes[i][0] < boxes[j][2] - 1 and boxes[j][0] < boxes[i][2] - 1 and boxes[i][1] < boxes[j][3] - 1 and boxes[j][1] < boxes[i][3] - 1)
        assert hits <= len(boxes) // 10, f'{hits} overlapping pills of {len(boxes)}'
        # v39 QA: link labels never sit on each other; trunks say their native VLAN
        mids = pg.evaluate("[...document.querySelectorAll('svg.diagram-svg [data-mid] text')].map(t=>{const r=t.getBoundingClientRect(),k=r.height*.18;return [r.left+1,r.top+k,r.right-1,r.bottom-k]})")
        clash = sum(1 for i in range(len(mids)) for j in range(i + 1, len(mids)) if mids[i][0] < mids[j][2] and mids[j][0] < mids[i][2] and mids[i][1] < mids[j][3] and mids[j][1] < mids[i][3])
        assert clash == 0, f'{clash} stacked link labels'
        assert 'native 1' in text, 'trunk native VLAN'
        assert pg.evaluate("[...document.querySelectorAll('svg.diagram-svg [data-mid=subnet] text')].map(t=>t.textContent)").count('198.51.100.12/30') == 1  # ISP-1 ─ R2 (RFC 5737 documentation prefix since v50; was 3.3.3.0/24)
        # browser print shows only the diagram
        pg.emulate_media(media='print'); pg.wait_for_timeout(200)
        assert pg.evaluate("getComputedStyle(document.querySelector('[role=menubar]')).visibility") == 'hidden'
        assert pg.evaluate("getComputedStyle(document.querySelector('svg.diagram-svg')).visibility") == 'visible'
        pg.emulate_media(media='screen')
        pg.screenshot(path=str(ART / 'atlas-v39-diagram.png'))
        # full interface IPs toggle
        pg.get_by_label('Interface IPs').select_option('full'); pg.wait_for_timeout(300)
        assert re.search(r'\d+\.\d+\.\d+\.\d+/\d+', pg.evaluate("[...document.querySelectorAll('svg.diagram-svg [data-pill] text')].map(t=>t.textContent).join(' ')"))
        pg.get_by_label('Interface IPs').select_option('host')
        # VLAN filter dims the rest; IP plan table lists VLANs, routed links and hosts
        pg.get_by_label('Highlight VLAN').select_option(index=1); pg.wait_for_timeout(300)
        assert pg.locator('svg.diagram-svg [data-dev][opacity="0.25"]').count() > 0
        pg.get_by_label('Highlight VLAN').select_option(''); pg.get_by_role('button', name='IP plan').click()
        plan = pg.get_by_role('region', name='IP plan'); expect(plan).to_contain_text('Routed links'); expect(plan).to_contain_text('192.168.1.0/24')
        pg.get_by_role('button', name='Close IP plan').click()
        # drag a device → board.diagramLayout; Auto-arrange clears it
        r1 = next(d for d in bd['devices'] if d['name'] == 'R1')
        g = svg.locator(f'[data-dev="{r1["id"]}"] use').bounding_box(); cx, cy = g['x'] + g['width'] / 2, g['y'] + g['height'] / 2
        pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx + 60, cy + 30, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
        dl = L.board().get('diagramLayout') or {}; assert r1['id'] in dl, dl
        pg.get_by_role('button', name='Auto-arrange').click(); pg.wait_for_timeout(400)
        assert not (L.board().get('diagramLayout') or {}), 'Auto-arrange clears manual positions'
        # click a device → selected and Configure opens
        sw = next(d for d in bd['devices'] if d['name'] == 'D-SW1')
        svg.locator(f'[data-dev="{sw["id"]}"] use').click(); pg.wait_for_timeout(400)
        expect(pg.get_by_role('tab', name='Config', exact=True).first).to_have_attribute('aria-selected', 'true')
        # SVG + PNG export
        with pg.expect_download() as d1: pg.get_by_role('button', name='Export SVG').click()
        s = Path(d1.value.path()).read_text(); assert s.startswith('<?xml') and 'dg-router' in s and 'SVI' in s
        with pg.expect_download() as d2: pg.get_by_role('button', name='Export PNG').click()
        assert Path(d2.value.path()).read_bytes()[:8] == b'\x89PNG\r\n\x1a\n'
        # the design pack carries diagram.svg
        pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='File', exact=True).click(); pg.locator('.menu-list').last.get_by_role('menuitem', name=re.compile('^Project details')).click(); pg.wait_for_timeout(400)
        pg.get_by_role('dialog', name='Project details & export').get_by_text('Export', exact=True).first.click(); pg.wait_for_timeout(300)
        with pg.expect_download() as d3: pg.get_by_role('button', name=re.compile('Download design pack')).click()
        names = zipfile.ZipFile(io.BytesIO(Path(d3.value.path()).read_bytes())).namelist(); assert 'diagram.svg' in names, names
        pg.keyboard.press('Escape')
        # an SVI whose VLAN is gone draws grey and says "down"
        pg.evaluate("(()=>{const k='network-atlas-builder-v1',b=JSON.parse(localStorage.getItem(k));const d=b.devices.find(x=>x.name==='A-SW1');delete (d.net??d.config).vlans['99'];localStorage.setItem(k,JSON.stringify(b));})()")
        pg.reload(); pg.wait_for_timeout(1500)
        if pg.get_by_label('Workspace view', exact=True).input_value() != 'diagram': pg.get_by_label('Workspace view', exact=True).select_option('diagram'); pg.wait_for_timeout(800)
        assert pg.evaluate("[...document.querySelectorAll('svg.diagram-svg text')].some(t=>/^VLAN 99: 192\\.168\\.99\\.11 \\(down\\)$/.test(t.textContent)&&t.getAttribute('fill')==='#8a979d')"), 'down SVI greyed'
        # large DC build: identical devices fold into grouped nodes; zoomed out, port pills give way (LOD)
        L.load('GB300 AI pod · 144 GPUs'); pg.wait_for_timeout(1500)
        if pg.get_by_label('Workspace view', exact=True).input_value() != 'diagram': pg.get_by_label('Workspace view', exact=True).select_option('diagram')
        pg.wait_for_timeout(1200)
        assert pg.locator('svg.diagram-svg [data-dev]').count() == len(L.board()['devices']), 'every device is visible by default'
        pg.get_by_label('Group similar devices').check()
        n = pg.locator('svg.diagram-svg [data-dev]').count(); assert 8 <= n < len(L.board()['devices']), n
        assert pg.evaluate("[...document.querySelectorAll('svg.diagram-svg text')].some(t=>/^9 × compute tray$/.test(t.textContent))")
        host = pg.locator('.dg-host').bounding_box()
        for _ in range(6): pg.mouse.move(host['x'] + 500, host['y'] + 300); pg.mouse.wheel(0, 400); pg.wait_for_timeout(60)
        pg.wait_for_timeout(600); assert pg.locator('svg.diagram-svg [data-pill]').count() == 0, 'LOD hides pills when zoomed out'
        # phone: options start closed, the diagram has the screen
        p2 = b.new_page(viewport={'width': 1000, 'height': 844}); L2 = Lab(p2); p2.set_default_timeout(8000)
        L2.load('Inter-VLAN routing'); p2.wait_for_timeout(500); p2.get_by_label('Workspace view', exact=True).select_option('diagram')
        p2.set_viewport_size({'width': 390, 'height': 844}); p2.reload(); p2.wait_for_timeout(1500)
        expect(p2.get_by_role('button', name='Diagram options')).to_be_visible(); expect(p2.locator('.dg-panel')).to_have_count(0)
        expect(p2.get_by_role('region',name='Device tray')).to_be_visible()
        expect(p2.get_by_role('navigation',name='Tools',exact=True)).to_be_visible()
        p2.get_by_role('button', name='Diagram options').click(); expect(p2.locator('.dg-panel')).to_be_visible()
        p2.close()
        # back to the 2D map
        L.menu('View', '2D map'); pg.wait_for_timeout(300); expect(pg.locator('svg.diagram-svg')).to_have_count(0)
        assert not L.errors, L.errors
        b.close()
    print('Diagram view: symbols, port pills + IPs, subnets, port-channel ring, SVI/VIP + roles, hosts, VLAN filter, IP plan, drag/auto-arrange, click → Configure, SVG/PNG, design pack: passed')

if __name__ == '__main__':
    main()
