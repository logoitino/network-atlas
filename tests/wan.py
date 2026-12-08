"""v38 WAN tools (browser): Meraki MX ▸ Config ▸ Security & SD-WAN ▸ SD-WAN & traffic shaping writes net.sdwan (vendor
meraki, wan1/wan2 members, flow preferences, performance classes, health-check target) and shows uplink status;
the WAN emulation control on a router port writes ifaces[p].impair from a preset and badges the cable on the map; and
File ▸ Export ▸ Data-center design package downloads a ZIP of the package files."""
import os, sys, zipfile, io
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}, accept_downloads=True); L = Lab(pg); pg.set_default_timeout(8000)

        # 1. Meraki MX SD-WAN & traffic shaping
        pg.get_by_label('Search equipment').fill('MX68'); pg.wait_for_timeout(300); pg.locator('.dtray-tile').first.click(); pg.wait_for_timeout(600)
        mx = next(d for d in L.board()['devices'] if (d.get('modelKey') or '').startswith('mx'))
        L.select_device(mx['name']); pg.wait_for_timeout(300)
        pg.get_by_role('tab', name='Config', exact=True).first.click(); pg.wait_for_timeout(300)
        pg.locator('.cfg-tab').get_by_text('SD-WAN & traffic shaping', exact=True).first.click(); pg.wait_for_timeout(300)
        form = pg.locator('.meraki-sdwan'); expect(form).to_contain_text('Security & SD-WAN')
        form.get_by_label('SD-WAN on (steer flows across both uplinks)').check()
        form.get_by_role('button', name='+ Add a preference').click()
        form.get_by_label('Flow 1 uplink').select_option('wan2')
        form.get_by_label('Uplink health check target').fill('8.8.4.4')
        form.get_by_role('button', name='Save changes').click(); pg.wait_for_timeout(500)
        sw = next(d for d in L.board()['devices'] if d['id'] == mx['id'])['net']['sdwan']
        assert sw['vendor'] == 'meraki' and sw['enabled'] and len(sw['members']) == 2, sw
        assert sw['rules'][0]['members'][0] == 2 and sw['rules'][0]['mode'] == 'sla' and sw['healthChecks'][0]['server'] == ['8.8.4.4'], sw
        assert len(sw['healthChecks'][0]['sla']) >= 3, 'the built-in performance classes are kept'
        expect(form).to_contain_text('Uplink status')
        pg.screenshot(path=str(ART / 'atlas-v38-meraki-sdwan.png'))

        # Juniper MX204 is not a Meraki MX: no Meraki SD-WAN page (QA P1-4)
        pg.keyboard.press('Escape'); pg.get_by_label('Search equipment').fill('MX204'); pg.wait_for_timeout(300); pg.locator('.dtray-tile').first.click(); pg.wait_for_timeout(600)
        jx = next(d for d in L.board()['devices'] if d.get('modelKey') == 'mx204'); L.select_device(jx['name']); pg.wait_for_timeout(300)
        pg.get_by_role('tab', name='Config', exact=True).first.click(); pg.wait_for_timeout(300)
        expect(pg.locator('.cfg-tab').get_by_text('SD-WAN & traffic shaping', exact=True)).to_have_count(0)

        # 2. WAN emulation on a router port: preset → ifaces[p].impair, badge on the cable
        L.load('Inter-VLAN routing'); pg.wait_for_timeout(800)
        r1 = L.dev('R1'); cab = next(c for c in L.board()['cables'] if r1['id'] in (c['a']['device'], c['b']['device']))
        port = cab['a']['port'] if cab['a']['device'] == r1['id'] else cab['b']['port']
        pg.locator(f'[data-port="{r1["id"]}:{port}"]').first.click(); pg.wait_for_timeout(300)
        pg.get_by_role('tab', name='Config', exact=True).first.click(); pg.wait_for_timeout(400)
        imp = pg.locator('details.cfg-impair'); imp.locator('summary').click()
        imp.get_by_role('radio', name='Congested').click(); pg.wait_for_timeout(500)
        got = L.dev('R1')['net']['ifaces'][port]['impair']
        assert got == {'latencyMs': 120, 'jitterMs': 35, 'lossPct': 1}, got
        expect(pg.locator('svg.builder-diagram .impair-tag')).to_have_count(1)
        expect(pg.locator('svg.builder-diagram .impair-tag')).to_contain_text('emulated')
        imp.get_by_role('radio', name='Good').click(); pg.wait_for_timeout(400)
        assert 'impair' not in L.dev('R1')['net']['ifaces'][port]
        expect(pg.locator('svg.builder-diagram .impair-tag')).to_have_count(0)

        # 3. Data-center design package (ZIP)
        pg.keyboard.press('Escape'); L.menu('Labs', 'Plan a network (Assistant)…'); pg.wait_for_timeout(800)
        pg.get_by_text('Data center', exact=True).first.click(); pg.wait_for_timeout(500)
        dlg = pg.locator('.planner').last
        dlg.get_by_role('button', name='Design my network').click(); pg.wait_for_timeout(1000)
        dlg.get_by_role('button', name='Build it on the map').click(); pg.wait_for_timeout(2000)
        with pg.expect_download() as dl:
            L.menu('File', 'Export', 'Data-center design package (ZIP)')
        data = Path(dl.value.path()).read_bytes(); names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        assert 'design-package.html' in names and any(n.endswith('.csv') for n in names), names
        assert not L.errors, L.errors
        b.close()
    print('WAN tools: Meraki SD-WAN & traffic shaping, WAN emulation presets + cable badge, DC design package ZIP: passed')

if __name__ == '__main__':
    main()
