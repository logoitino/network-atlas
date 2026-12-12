"""Multi-floor compressed floor-plan upload, room/door/elevator building, and 2D <-> 3D City sync.
Run from Terminal.app: scripts/run-browser-suite.sh world-floorplan
"""
import struct, tempfile, zlib
from pathlib import Path
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

def make_png(w=64, h=48, rgb=(220, 236, 248)):
    """Build a valid, CRC-checked RGB PNG offline with Python stdlib."""
    def chunk(ctype, data):
        return struct.pack('>I', len(data)) + ctype + data + struct.pack('>I', zlib.crc32(ctype + data) & 0xffffffff)
    row = b'\x00' + bytes(rgb) * w
    ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(row * h)) + chunk(b'IEND', b'')

with tempfile.TemporaryDirectory() as td:
    fp1 = Path(td) / 'floor1.png'
    fp2 = Path(td) / 'floor2.png'
    fp1.write_bytes(make_png(64, 48, (220, 236, 248)))
    fp2.write_bytes(make_png(64, 48, (232, 244, 224)))

    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page = ctx.new_page()
        lab = Lab(page, 'world')
        expect(page.locator('.world-view')).to_be_visible()

        # 1. Add a commercial building and open Floor plan studio
        page.get_by_label('Add a site', exact=True).select_option('commercial')
        page.wait_for_timeout(350)
        page.get_by_role('button', name='Floor plan', exact=True).first.click()
        panel = page.locator('.wv-fp-panel')
        expect(panel).to_be_visible()

        # 2. Upload Floor 1 image -> compressed inline data URL
        panel.locator('input[type="file"]').set_input_files(str(fp1))
        expect(page.locator('image.wv-fp-img')).to_be_visible(timeout=8000)

        # 3. Add a new story (combines into the SAME building) and upload Floor 2
        panel.get_by_role('button', name='+ Add floor', exact=True).click()
        panel.locator('input[type="file"]').set_input_files(str(fp2))
        expect(page.locator('image.wv-fp-img')).to_be_visible(timeout=8000)

        # 4. Stamp a stacked Elevator across all floors, draw a Room, and place a Door
        panel.get_by_role('radio', name='Elevator', exact=True).click()
        svg = page.locator('svg.wv-svg')
        bb = svg.bounding_box(); assert bb
        cx, cy = bb['x'] + bb['width'] * 0.38, bb['y'] + bb['height'] * 0.48
        page.mouse.click(cx, cy)
        expect(page.locator('.wv-zone.k-elevator').first).to_be_visible()

        panel.get_by_role('radio', name='Room', exact=True).click()
        page.mouse.move(cx + 45, cy - 30); page.mouse.down()
        page.mouse.move(cx + 150, cy + 50, steps=6); page.mouse.up()

        panel.get_by_role('radio', name='Door', exact=True).click()
        page.mouse.click(cx + 95, cy - 30)
        expect(page.locator('.wv-opening').first).to_be_visible()

        # 4b. Verify Snap 0.5 m grid checkbox & Rotate 90° clockwise (swaps 64x48 -> 48x64)
        expect(panel.get_by_label('Snap 0.5 m grid')).to_be_checked()
        panel.get_by_role('button', name='Rotate 90° ↻', exact=True).click()
        page.wait_for_timeout(400)

        # 5. Verify saved board state has 1 multi-story site with compressed floorPlans + rotated F2 + stacked elevator + opening
        page.wait_for_timeout(600)
        b = lab.board()
        assert len(b['sites']) == 1, b['sites']
        s = b['sites'][0]
        assert s['floors'] >= 2, s['floors']
        assert len(s.get('floorPlans', [])) == 2, s.get('floorPlans')
        f2 = next(fp for fp in s['floorPlans'] if fp['floor'] == s['floors'])
        assert f2['widthPx'] == 48 and f2['heightPx'] == 64, f2
        for fp in s['floorPlans']:
            assert fp['dataUrl'].startswith(('data:image/webp;base64,', 'data:image/jpeg;base64,', 'data:image/png;base64,')), fp['dataUrl'][:40]
            assert len(fp['dataUrl']) <= 350_000
        elevs = [z for z in s.get('zones', []) if z['kind'] == 'elevator']
        assert len(elevs) == s['floors'], elevs
        assert len(s.get('openings', [])) >= 1

        # 6. Live sync to 3D City & verify direct Upload map button exists on selected building
        panel.get_by_role('button', name='View in 3D city', exact=True).click()
        expect(page.locator('canvas.w3d-canvas')).to_be_visible(timeout=15000)
        page.wait_for_timeout(1000)
        page.locator('.w3d-label').first.click()
        expect(page.get_by_role('button', name='Upload map', exact=True)).to_be_visible(timeout=5000)
        assert not lab.errors, lab.errors
        ctx.close()
        browser.close()
print('world-floorplan: ok')
