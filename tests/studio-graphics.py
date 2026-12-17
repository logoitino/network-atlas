"""Classic Lab and bench under the same script-only frame as the team artifact."""
from pathlib import Path
from urllib.parse import unquote, urlparse
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, URL

with sync_playwright() as p:
    browser = launch(p)
    page = browser.new_page(viewport={'width':1440,'height':900}, reduced_motion='reduce')
    page.set_default_timeout(14000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console',lambda m: errors.append(m.text[:200]) if m.type=='error' else None)
    page.route('https://viewer.test/**',lambda r:r.fulfill(content_type='text/html',body='<style>body{margin:0}iframe{border:0;display:block;width:100%;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>'))
    page.goto('https://viewer.test/')
    page.locator('iframe').evaluate('(f,src)=>f.srcdoc=src', Path(unquote(urlparse(URL).path)).read_text())
    app = page.frame_locator('iframe')
    def btn(name):return app.get_by_role('button',name=name,exact=True).last
    def rendered(sel):
        c = app.locator(sel).first
        expect(c).to_be_visible()
        assert c.evaluate('e=>e.width>120 && e.height>120 && !e.getContext("webgl2").isContextLost()')
        return c
    expect(app.locator('main.builder')).to_be_visible()
    btn('Load a starter lab').click()
    expect(app.locator('svg.builder-diagram [data-device]').first).to_be_attached()
    app.get_by_label('Workspace view',exact=True).select_option('3d')
    rendered('.network-webgl canvas')
    app.locator('nav.workspaces .ws-home-btn').click()
    app.locator('.ss-destinations').get_by_text('Classic lab',exact=True).click()
    btn('3D hardware').click()
    c = rendered('.hardware-view canvas')
    btn('Open chassis').click()
    for width in (1440,1280,1024,920,768,390):
        page.set_viewport_size({'width':width,'height':900})
        page.wait_for_timeout(280)
        a,b = c.bounding_box(),app.locator('.full-lab .toolbox').bounding_box()
        print(width,round(a['width']),round(a['height']),flush=True)
        assert 280<=a['height']<=900, ('canvas must not grow from its own backing-store ratio',a)
        assert a['width']>=min(340,width-28) and a['x']+a['width']<=width+1, a
        assert a['x']+a['width']<=b['x']+1 or a['y']+a['height']<=b['y']+1,(a,b)
    page.set_viewport_size({'width':1440,'height':900})
    btn('Rear').click(); btn('Reassemble').click(); btn('Hide tools').click()
    btn('Inspect selected').click(); rendered('.hardware-view canvas')
    assert not errors,errors
    browser.close()
print('Sandboxed bench, Classic hardware, controls and responsive tutor clearance passed')
