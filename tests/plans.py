"""Plans workspace in Chromium: sample sheet, PNG and PDF upload, calibrate, trace a room, stamps, measurement, takeoff,
checks, undo, Build in World, phone width and a sandboxed Artifact-style frame."""
import struct, zlib, tempfile, os
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL

TMP = Path(tempfile.mkdtemp())

def png(path, w=1000, h=600):
    """A white 1000×600 floor plan: a 2 px black outer wall and one interior wall."""
    rows = []
    for y in range(h):
        row = bytearray(b'\x00')
        for x in range(w):
            wall = x < 4 or x >= w - 4 or y < 4 or y >= h - 4 or (498 <= x <= 501 and y < 400)
            row += b'\x20\x20\x20' if wall else b'\xff\xff\xff'
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', raw) + chunk(b'IEND', b''))

def pdf(path):
    """One-page vector PDF (792 × 612 pt) with a rectangle and a wall."""
    content = b'4 w 36 36 720 540 re S 396 36 m 396 400 l S'
    objs = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Contents 4 0 R >>',
            b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream']
    out = bytearray(b'%PDF-1.4\n'); offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out)); out += b'%d 0 obj\n' % i + o + b'\nendobj\n'
    x = len(out); out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1)
    for o in offs: out += b'%010d 00000 n \n' % o
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, x)
    path.write_bytes(bytes(out))

PNG, PDF = TMP / 'office-floor.png', TMP / 'drawing-set.pdf'
png(PNG); pdf(PDF)

def to_screen(frame, x, y):
    """Sheet pixel → page coordinates through the live view transform."""
    return frame.evaluate("""([x,y])=>{const svg=document.querySelector('.pl-svg'),g=svg.querySelector(':scope > g'),r=svg.getBoundingClientRect();
      const m=/translate\\(([-\\d.e]+) ([-\\d.e]+)\\) scale\\(([-\\d.e]+)\\)/.exec(g.getAttribute('transform'));return [r.left+(+m[1])+x*(+m[3]),r.top+(+m[2])+y*(+m[3])];}""", [x, y])

def click_sheet(page, frame, x, y, offset=(0, 0)):
    sx, sy = to_screen(frame, x, y); page.mouse.click(sx + offset[0], sy + offset[1]); page.wait_for_timeout(60)

def tool(app, name):
    app.get_by_role('toolbar', name='Plan tools').get_by_role('button', name=name, exact=True).click()

def board_of(page, frame=None):
    return (frame or page).evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1")||"null")')

with sync_playwright() as p:
    browser = launch(p)

    # 1 · desktop: sample sheet, upload, calibrate, trace, stamp, measure, takeoff, checks, undo, build
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page.set_default_timeout(10000)
    lab = Lab(page, 'plans')
    app = page.locator('.plans')
    expect(app).to_be_visible()
    expect(page.locator('main.builder h1')).to_have_text('Plans')
    expect(app.get_by_role('button', name='Sample office floor', exact=False)).to_be_visible()
    app.get_by_role('tab', name='Takeoff').click()
    expect(app.locator('.pl-takeoff')).to_contain_text('Wireless access point')
    expect(app.locator('.pl-takeoff')).to_contain_text('TR1-001')
    app.get_by_role('tab', name='Checks', exact=False).click()
    expect(app.locator('.pl-checks .lv-error')).to_have_count(0)

    app.locator('input[type=file]').set_input_files(str(PNG))
    expect(app.get_by_role('button', name='office-floor', exact=False)).to_be_visible()
    expect(page.locator('.pl-svg image')).to_have_count(1)
    assert page.locator('.pl-svg image').get_attribute('href').startswith('data:image/')
    expect(app.locator('.pl-hint')).to_contain_text('calibrate first')

    # calibrate: the outer wall is 1000 px wide; call it 100 ft
    click_sheet(page, page, 0, 300); click_sheet(page, page, 1000, 300)
    ask = app.get_by_role('dialog', name='Calibrate')
    ask.get_by_label('Real length').fill("100'"); ask.get_by_role('button', name='Set scale').click()
    expect(app.locator('.pl-hint')).to_contain_text("Calibrated: 100'")

    # trace a room with ortho + vertex snap; name it
    tool(app, 'Room')
    for x, y in [(20, 20), (480, 22), (480, 380), (20, 380)]:
        click_sheet(page, page, x, y)
    page.keyboard.press('Enter')
    room = app.get_by_role('dialog', name='Name this room')
    room.get_by_label('Room name').fill('Office A'); room.get_by_label('Room type').select_option('office'); room.get_by_role('button', name='Add').click()

    # stamps: telecom room, a dual data outlet and an AP
    tool(app, 'Stamp'); app.get_by_label('Stamp', exact=True).select_option('tr'); click_sheet(page, page, 900, 500)
    app.get_by_label('Stamp', exact=True).select_option('data-drop'); click_sheet(page, page, 100, 100)
    app.get_by_label('Stamp', exact=True).select_option('wap'); click_sheet(page, page, 250, 200)
    # a 25 ft length measurement
    tool(app, 'Length'); click_sheet(page, page, 600, 100); click_sheet(page, page, 850, 100)

    app.get_by_role('tab', name='Markups', exact=False).click()
    rows = app.locator('.pl-list tbody tr')
    expect(rows).to_have_count(5)
    expect(app.locator('.pl-list')).to_contain_text("25'")
    expect(app.locator('.pl-list')).to_contain_text('Office A')
    expect(app.locator('.pl-list')).to_contain_text('ft²')

    # undo removes the last markup, redo-free: Ctrl+Z on the board history
    app.locator('.pl-svg').hover(); page.keyboard.press('Control+z')
    expect(rows).to_have_count(4)

    app.get_by_role('tab', name='Takeoff').click()
    t = app.locator('.pl-takeoff')
    expect(t).to_contain_text('Data outlet (2 jacks)'); expect(t).to_contain_text('TR1-001'); expect(t).to_contain_text('estimate')
    app.get_by_role('button', name='Copy takeoff as CSV').click()
    csv = app.get_by_label('Takeoff CSV')
    expect(csv).to_be_focused(); assert 'Cable label,Outlet' in csv.input_value()
    app.locator('.pl-csv').get_by_role('button', name='Done').click()

    app.get_by_role('toolbar', name='Plan tools').get_by_role('button', name='Build in World').click()
    built = app.locator('.pl-built')
    expect(built).to_contain_text('ready in World')
    b = board_of(page)
    site = next(s for s in b['sites'] if s['id'].startswith('bldg-plan'))
    assert any(z['name'] == 'Office A' and z['kind'] == 'office' for z in site['zones']), site['zones']
    assert any(d['kind'] == 'ap' and d.get('site') == site['id'] for d in b['devices'])
    assert any(c.get('label', '').startswith('TR1-') and c.get('lengthM', 0) > 0 for c in b['cables'])
    assert site.get('floorPlans'), 'the uploaded drawing becomes the World floor backdrop'
    assert b['plans']['sheets'][-1]['scale']['lengthM'] > 30
    built.get_by_role('button', name='Open in World').click()
    expect(page.locator('main.builder h1')).to_have_text('World')

    # PDF drawing set → sheet image through pdf.js
    page.goto(URL + '#plans'); expect(app).to_be_visible()
    app.locator('input[type=file]').set_input_files(str(PDF))
    expect(app.get_by_role('button', name='drawing-set', exact=False)).to_be_visible(timeout=20000)
    img = page.locator('.pl-svg image'); expect(img).to_have_count(1)
    assert img.get_attribute('href').startswith('data:image/')
    assert not lab.errors, lab.errors
    page.close()

    # 2 · phone width: no sideways page scroll, canvas and panels reachable
    page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    lab = Lab(page, 'plans')
    expect(page.locator('.pl-svg')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    page.locator('.plans').get_by_role('tab', name='Checks', exact=False).click()
    expect(page.locator('.pl-ok, .pl-checks')).to_be_visible()
    assert not lab.errors, lab.errors
    page.close()

    # 3 · sandboxed allow-scripts frame (Meta Artifacts): sample, PDF upload through the blob worker, build
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page.set_default_timeout(12000)
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    source = Path(unquote(urlparse(URL).path)).read_text()
    page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<body style="margin:0"><iframe width="1440" height="900" style="border:0" sandbox="allow-scripts"></iframe></body>'))
    page.goto('https://viewer.test/')
    page.locator('iframe').evaluate('(f,s)=>{f.srcdoc=s.replace("<head>","<head><script>location.hash=\\"plans\\"</script>")}', source)
    frame = page.frame_locator('iframe')
    fr = page.frames[-1]
    expect(frame.locator('.plans')).to_be_visible()
    frame.locator('.plans input[type=file]').set_input_files(str(PDF))
    expect(frame.locator('.plans').get_by_role('button', name='drawing-set', exact=False)).to_be_visible(timeout=20000)
    expect(frame.locator('.pl-svg image')).to_have_count(1)
    frame.locator('.plans').get_by_role('button', name='Sample office floor', exact=False).click()
    frame.locator('.plans').get_by_role('toolbar', name='Plan tools').get_by_role('button', name='Build in World').click()
    expect(frame.locator('.pl-built')).to_contain_text('ready in World')
    assert not errors, errors
    browser.close()
print('Plans: sample, PNG + PDF upload, calibrate, room trace, stamps, length, takeoff + CSV, checks, undo, Build in World, phone, sandboxed frame passed')
