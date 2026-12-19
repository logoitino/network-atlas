"""Original bytes → corrected outline → calibrated 3D and handover, in both normal and script-only views."""
import base64, json, os, struct, zipfile, zlib
from pathlib import Path
from urllib.parse import unquote,urlparse
from playwright.sync_api import sync_playwright,expect
from _legacy import launch,URL

# L shaped building; the absent quadrant catches rectangular approximations.
W,H=480,320
CORNERS=[(60,45),(410,45),(410,155),(245,155),(245,270),(60,270)]
def png(closed=True):
    px=[bytearray([245])*W for _ in range(H)]
    def dot(x,y):
        for i in range(y-2,y+3):px[i][x-2:x+3]=bytes([18])*5
    for i,(x,y) in enumerate(CORNERS):
        if i==len(CORNERS)-1 and not closed:break
        xx,yy=CORNERS[(i+1)%len(CORNERS)];n=max(abs(xx-x),abs(yy-y))
        for a in range(n+1):dot(round(x+(xx-x)*a/n),round(y+(yy-y)*a/n))
    def chunk(tag,data):return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',W,H,8,0,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(b'\0'+r for r in px)))+chunk(b'IEND',b'')

def verify(browser,sandbox):
    page=browser.new_page(viewport={'width':1440,'height':940},reduced_motion='reduce',accept_downloads=True);page.set_default_timeout(13000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    if sandbox:
        source=Path(unquote(urlparse(URL).path)).read_text()
        page.route('https://viewer.test/**',lambda r:r.fulfill(content_type='text/html',body='<style>body{margin:0}iframe{border:0;width:100%;height:100vh;display:block}</style><iframe sandbox="allow-scripts"></iframe>'))
        page.goto('https://viewer.test/');page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s',source);app=page.frame_locator('iframe')
        app.get_by_role('navigation',name='Lab workspaces').get_by_role('button',name='Project Studio',exact=True).click()
    else:
        page.goto(URL+'#studio');app=page
    st=app.get_by_role('main',name='Project Studio')
    def step(name):st.locator('.st-steps .st-step').filter(has_text=name).click()
    step('Design')
    bp=st.get_by_role('region',name='Construction blueprint')
    def btn(name):return bp.get_by_role('button',name=name,exact=True)
    source=png();upload=bp.get_by_label('Upload blueprint image');upload.set_input_files({'name':'L-shape.png','mimeType':'image/png','buffer':source})
    poly=bp.get_by_test_id('clean-outline');expect(poly).to_be_attached();expect(btn('3D preview')).to_be_disabled()
    pts=[[float(x) for x in s.split(',')] for s in poly.get_attribute('points').split()];assert len(pts)>=6,pts
    btn('Original').click();image=bp.get_by_alt_text('Original uploaded blueprint');expect(image).to_be_visible()
    assert image.get_attribute('src').split(',')[1]==base64.b64encode(source).decode()
    btn('Redraw outline').click();canvas=bp.locator('svg.drawing')
    def tap(x,y):
        box=canvas.bounding_box();canvas.click(position={'x':box['width']*x/W,'y':box['height']*y/H})
    for x,y in CORNERS:tap(x,y)
    btn('Finish outline').click();expect(poly).to_be_attached();expect(bp.get_by_text('Review the outline',exact=True)).to_be_visible()
    btn('Calibrate scale').click();tap(60,45);tap(410,45);bp.get_by_label('Length unit').select_option('m');bp.get_by_label('Known length').fill('35');btn('Set scale').click();expect(bp.get_by_text('User-calibrated scale',exact=False)).to_be_visible()
    btn('Place field marker').click();tap(100,110);bp.get_by_label('Marker name').fill('Receiving door A');btn('Save marker').click();expect(bp.get_by_text('Receiving door A',exact=True)).to_be_visible()
    expect(bp.get_by_text('enclosed',exact=False)).to_have_count(0)
    btn('Confirm exterior outline').click();expect(bp.get_by_text('Outline reviewed',exact=True)).to_be_visible()
    expect(bp.get_by_text('enclosed',exact=False)).to_be_visible()
    btn('3D preview').click();expect(bp.get_by_text('Schematic exterior',exact=False)).to_be_visible();expect(bp.get_by_label('Wall height in meters')).to_be_visible()
    if os.getenv('BLUEPRINT_SHOTS') and not sandbox:page.screenshot(path=Path(os.environ['BLUEPRINT_SHOTS'])/'blueprint-3d.png')
    step('Handover');expect(st.get_by_text('Blueprint: original image, reviewed outline',exact=False)).to_be_visible()
    if not sandbox:
        with page.expect_download() as d:st.get_by_role('button',name='Export project pack (.zip)',exact=True).click()
        with zipfile.ZipFile(d.value.path()) as z:
            assert z.read('blueprint/original.png')==source
            assert b'Receiving door A' in z.read('blueprint/outline.svg')
            plan=json.loads(z.read('blueprint/plan.json'));assert plan['checked'] and abs(plan['metersPerPixel']-.1)<.002
    step('Design');expect(btn('3D preview')).to_have_attribute('aria-pressed','true');btn('Blueprint backup').click();saved=bp.get_by_label('Blueprint backup text').input_value();assert json.loads(saved)['blueprint']['markers'][0]['label']=='Receiving door A'
    btn('Replace blueprint').click();upload.set_input_files({'name':'Open-plan.png','mimeType':'image/png','buffer':png(False)});expect(bp.get_by_text('Open-plan.png',exact=True)).to_be_visible();expect(btn('3D preview')).to_be_disabled()
    btn('Restore blueprint backup').click();bp.get_by_label('Paste blueprint backup').fill(saved);btn('Restore saved blueprint').click();expect(bp.get_by_text('Outline reviewed',exact=True)).to_be_visible()
    if os.getenv('BLUEPRINT_SHOTS') and not sandbox:
        btn('Clean outline').click();bp.get_by_label('Overlay original').uncheck();bp.scroll_into_view_if_needed();page.screenshot(path=Path(os.environ['BLUEPRINT_SHOTS'])/'blueprint-trace.png')
    page.set_viewport_size({'width':390,'height':840})
    assert st.evaluate('e=>e.scrollWidth<=innerWidth+1'), 'studio overflows the mobile viewport'
    if not sandbox:
        # Corrupt only the confirmation bit in the real autosave; the original should remain available, but the cleaned export must stay locked.
        page.evaluate('''()=>{const k='atlas.studio.project',p=JSON.parse(localStorage.getItem(k));p.blueprint.checked='false';localStorage.setItem(k,JSON.stringify(p));}''')
        page.reload();expect(bp.get_by_alt_text('Original uploaded blueprint')).to_be_visible();expect(btn('3D preview')).to_be_disabled()
        step('Handover');expect(st.get_by_role('button',name='Clean outline (SVG)',exact=True)).to_have_count(0)
        with page.expect_download() as d:st.get_by_role('button',name='Export project pack (.zip)',exact=True).click()
        with zipfile.ZipFile(d.value.path()) as z:assert 'blueprint/outline.svg' not in z.namelist() and z.read('blueprint/original.png')==source
        page.evaluate('''()=>{const k='atlas.studio.project',p=JSON.parse(localStorage.getItem(k));p.blueprint.checked=true;p.blueprint.source.dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';localStorage.setItem(k,JSON.stringify(p));}''')
        page.reload();expect(st.get_by_text('Blueprint omitted:',exact=False)).to_be_visible();expect(st.get_by_role('button',name='Clean outline (SVG)',exact=True)).to_have_count(0)
    assert not errors,errors
    page.close();print('Blueprint workflow passed',('sandbox' if sandbox else 'normal'),flush=True)

with sync_playwright() as p:
    b=launch(p)
    for sandbox in (False,True):verify(b,sandbox)
    b.close()
