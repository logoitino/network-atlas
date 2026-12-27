"""v46 Apple-grade UX (browser): one primary per context (empty board → Load a starter lab; with gear → Check), calm mode
(one message, View ▸ Calm mode toggles), light materials over the canvas, spring motion tokens + popovers that grow, success
ticks, New workspace without a confirm (Undo instead), the command palette does anything (fuzzy, recent, Handbook, how-tos,
missions, CLI on the selected device, from the Studio too), the Mission Guide in the one guide surface, labels on every
control, reduced motion."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))
PRIMARY = "(()=>[...document.querySelectorAll('main.builder button')].filter(b=>{const r=b.getBoundingClientRect();if(!r.width||b.closest('svg'))return false;const c=getComputedStyle(b);return c.backgroundColor==='rgb(11, 122, 90)'&&c.visibility!=='hidden'}).map(b=>(b.textContent||'').trim().slice(0,30)))()"
UNLABELED = "(()=>[...document.querySelectorAll('button,input,select,textarea,[role=menuitem],[role=tab]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&!e.closest('svg')&&!((e.getAttribute('aria-label')||e.getAttribute('title')||(e.labels&&e.labels[0]?.textContent)||e.textContent||e.getAttribute('placeholder')||'').trim())}).length)()"

def palette(pg, q):
    pg.keyboard.press('Control+k'); pg.wait_for_timeout(250); inp = pg.get_by_label('Search commands'); inp.fill(q); pg.wait_for_timeout(200)
    return pg.locator('.cmd-palette li[role=option]')

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000); pg.wait_for_timeout(900)
        # 1. empty board: one primary — Load a starter lab; Check recedes; calm: the floating card does not repeat the empty state
        prim = pg.evaluate(PRIMARY); assert any('starter lab' in t for t in prim) and not any('Check my setup' in t for t in prim), prim
        expect(pg.locator('section.live-guide')).to_have_count(0)
        assert pg.evaluate(UNLABELED) == 0
        pg.screenshot(path=str(ART / 'atlas-v46-apple-empty.png'))
        # View ▸ Calm mode off brings the extra guidance back (power within one step)
        L.menu('View', 'Calm mode — show less until you need it'); pg.wait_for_timeout(300); expect(pg.locator('section.live-guide')).to_have_count(1)
        L.menu('View', 'Calm mode — show less until you need it'); pg.wait_for_timeout(300); expect(pg.locator('section.live-guide')).to_have_count(0)
        # 2. with gear: Check is the primary; success gets a tick
        L.load('Campus core / access'); pg.wait_for_timeout(900)
        assert any('Check my setup' in t for t in pg.evaluate(PRIMARY))
        expect(pg.locator('.hud-status.ok')).to_have_count(1)
        L.menu('View', 'CLI', 'Open the CLI when I click a device'); pg.wait_for_timeout(300)  # v77: off for the glide checks (a click that opens the CLI refits the map on purpose, cli-dock.py)
        # a press during a camera glide stops it at the current pose and lands on what is under the pointer
        for _ in range(6): pg.mouse.move(700, 450); pg.mouse.wheel(0, -400); pg.wait_for_timeout(60)
        pg.wait_for_timeout(900); pg.keyboard.press('Alt+0'); pg.wait_for_timeout(90)
        assert pg.evaluate("document.querySelector('svg.builder-diagram').classList.contains('cam-live')"), 'Fit glides'
        # press on the visible part of a device that no floating card covers (mid-glide the layer is still zoomed in)
        pt = pg.evaluate('''()=>{const st=document.querySelector('.map-stage').getBoundingClientRect();let best=null;
          for(const g of document.querySelectorAll('svg.builder-diagram g[data-device]')){const f=g.querySelector('.faceplate,.far-face')||g;const b=f.getBoundingClientRect();
            const l=Math.max(b.left,st.left+70),r=Math.min(b.right,st.right-30),t=Math.max(b.top,st.top+70),bt=Math.min(b.bottom,st.bottom-70);if(r-l<12||bt-t<8)continue;
            const x=(l+r)/2,y=(t+bt)/2,e=document.elementFromPoint(x,y);if(!e||e.closest('.live-guide,.sel-bar,.bottom-dock,button,[role=dialog],.mission-host,.tool-rail'))continue;
            const a=(r-l)*(bt-t);if(!best||a>best[2])best=[x,y,a,g.getAttribute('data-device')];}return best||[st.left+st.width*.4,st.top+st.height*.5,0,null]}''')  # no device in view: press the map itself
        pg.evaluate("document.addEventListener('pointerdown',e=>{window.__downDev=e.target?.closest?.('[data-device]')?.getAttribute('data-device')||null},{capture:true,once:true})")
        pg.mouse.click(pt[0], pt[1]); pg.wait_for_timeout(150)
        v1 = pg.locator('svg.builder-diagram').get_attribute('viewBox'); pg.wait_for_timeout(500)
        assert v1 == pg.locator('svg.builder-diagram').get_attribute('viewBox'), 'the glide stopped where it was'
        # …and the press landed on what was under the pointer at pointerdown (opening docked Configure narrows the SVG on pointerup)
        under = pg.evaluate('window.__downDev')
        if under:
            nm = next(d['name'] for d in L.board()['devices'] if d['id'] == under)
            expect(pg.locator('.sel-chip').first).to_contain_text(re.compile(re.escape(nm), re.I))
        pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); pg.keyboard.press('Alt+0'); pg.wait_for_timeout(900)
        # 3. materials + motion tokens
        assert pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--spring').includes('linear(')")
        pg.locator('.check-btn').first.click(); pg.wait_for_timeout(500)
        assert 'blur' in pg.locator('.check-panel').first.evaluate("e=>getComputedStyle(e).backdropFilter"), 'Check panel is a light material'
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        dv = L.dev('access-1'); pg.locator(f'[data-device="{dv["id"]}"]').first.click(button='right'); pg.wait_for_timeout(120)
        assert pg.locator('.context-menu').evaluate("e=>getComputedStyle(e).animationName") == 'atlas-pop', 'popover grows from where it was opened'
        pg.keyboard.press('Escape')
        # 4. New workspace: no confirm dialog; Undo restores
        dialogs = []; pg.on('dialog', lambda d: (dialogs.append(d.message), d.dismiss()))
        n = len(L.board()['devices']); L.menu('File', 'New workspace'); pg.wait_for_timeout(400)
        assert not dialogs and len(L.board()['devices']) == 0, dialogs
        pg.locator('.undo-btn').first.click(); pg.wait_for_timeout(400); assert len(L.board()['devices']) == n
        # 5. command palette: fuzzy, how-tos, Handbook, missions, CLI on the selected device, recent
        opts = palette(pg, 'chk'); assert 'Check my setup' in opts.first.inner_text(), opts.first.inner_text()
        opts = palette(pg, 'how to dual isp') if False else (pg.get_by_label('Search commands').fill('how to dual isp'), pg.wait_for_timeout(200), pg.locator('.cmd-palette li[role=option]'))[2]
        assert any('How to:' in t for t in opts.all_inner_texts()[:5]), opts.all_inner_texts()[:5]
        pg.get_by_label('Search commands').fill('poe budget'); pg.wait_for_timeout(200); assert pg.locator('.cmd-palette li[role=option]').count() > 0
        pg.get_by_label('Search commands').fill('chk'); pg.wait_for_timeout(150); pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
        expect(pg.locator('.check-panel')).to_have_count(1); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        pg.keyboard.press('Control+k'); pg.wait_for_timeout(250)
        expect(pg.locator('.cmd-palette .cp-group').first).to_have_text('Recent'); assert 'Check my setup' in pg.locator('.cmd-palette li[role=option]').first.inner_text()
        pg.keyboard.press('Escape')
        L.select_device('access-1'); pg.wait_for_timeout(200)
        opts = palette(pg, 'show version'); assert any('access-1' in t or 'show version' in t for t in opts.all_inner_texts()[:6]), opts.all_inner_texts()[:6]
        pg.keyboard.press('Escape')
        pg.screenshot(path=str(ART / 'atlas-v46-apple-map.png'))
        # 6. Mission Guide in the one guide surface (Learn ▸ Guide me…)
        L.menu('Learn', 'Guide me through a difficult setup…'); pg.wait_for_timeout(300)
        expect(pg.locator('.cmd-palette li[role=option]').first).to_contain_text('Mission:'); pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
        mh = pg.get_by_role('complementary', name='Mission guide'); expect(mh).to_be_visible()
        assert pg.locator('nav.breadcrumb li').last.inner_text().startswith('Mission:')
        expect(pg.locator('section.live-guide')).to_have_count(0)
        assert 'blur' in mh.evaluate("e=>getComputedStyle(e).backdropFilter")
        vp = mh.get_by_role('group', name='Vendor')
        if vp.count():  # a vendor variant restarts the mission on that vendor's gear
            other = vp.get_by_role('button').nth(1); other.click(); pg.wait_for_timeout(2000); expect(other).to_have_attribute('aria-pressed', 'true'); expect(mh).to_be_visible()
        pg.screenshot(path=str(ART / 'atlas-v46-apple-mission.png'))
        # v46 QA P1-3: Mission Guide buttons readable (no white on white), one filled primary per action row
        bad = pg.evaluate("""(()=>{const lum=c=>{const m=c.match(/[\\d.]+/g).map(Number);return [m[0],m[1],m[2]].map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)};
          return [...document.querySelectorAll('.mission-host .msn button')].filter(b=>b.getBoundingClientRect().width&&(b.textContent||'').trim()).map(b=>{const c=getComputedStyle(b);let bg=c.backgroundColor;if(/rgba\\(.*, 0\\)/.test(bg)||bg==='transparent')bg='rgb(255, 255, 255)';const a=lum(c.color),z=lum(bg);return [(b.textContent||'').trim().slice(0,20),(Math.max(a,z)+.05)/(Math.min(a,z)+.05)]}).filter(x=>x[1]<4.5)})()""")
        assert not bad, ('mission buttons under 4.5:1', bad)
        # v46 QA P1-5: every tour stop moves the camera — 2D map, 3D bench and the World city each answer the shared tour
        tw = mh.get_by_role('button', name=re.compile('Walk me through'))
        if tw.count():
            pg.evaluate("(()=>{const t=window.__atlasTour,o={...t};window.__tlog=[];for(const k of ['focusDevice','focusPath','focusBuilding'])t[k]=(...a)=>{const r=o[k](...a);r.then(x=>window.__tlog.push(x));return r;};})()")
            tw.click(); pg.wait_for_timeout(400)
            for _ in range(3):
                mh.locator('.msn-tour').get_by_role('button', name='Show me').click(); pg.wait_for_timeout(1400)
                nx = mh.locator('.msn-tour').get_by_role('button', name='Next', exact=True)
                if nx.is_enabled(): nx.click(); pg.wait_for_timeout(300)
            pg.wait_for_timeout(800); log = pg.evaluate('window.__tlog')
            assert len(log) == 3 and all(x['ok'] and x['host'] == '2d-map' for x in log), ('every tour stop reaches the 2D map', log)
            L.view('3d'); pg.wait_for_timeout(2500); assert '3d-bench' in pg.evaluate('window.__atlasTour.hosts()')
            did = L.board()['devices'][0]['id']; r = pg.evaluate(f"window.__atlasTour.focusDevice('{did}')"); assert r['ok'] and r['host'] == '3d-bench', r
            L.view('2d'); pg.wait_for_timeout(600)
        # P2-14 palette ranking: an exact action beats fuzzy noise
        opts = palette(pg, 'calm'); assert 'calm mode' in opts.first.inner_text().lower(), opts.first.inner_text(); pg.keyboard.press('Escape')
        opts = palette(pg, 'ospf'); assert 'ospf' in opts.first.inner_text().lower() and not any('AI job' in t for t in opts.all_inner_texts()[:3]), opts.all_inner_texts()[:3]; pg.keyboard.press('Escape')
        # 7. palette from the Studio
        pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Project Studio').click(); pg.wait_for_timeout(600)
        pg.keyboard.press('Control+k'); pg.wait_for_timeout(1200); expect(pg.locator('.cmd-palette')).to_be_visible(); pg.keyboard.press('Escape')
        # 8. reduced motion: popovers do not animate
        pg.emulate_media(reduced_motion='reduce'); pg.keyboard.press('Control+k'); pg.wait_for_timeout(200)
        assert pg.locator('.cmd-palette').evaluate("e=>getComputedStyle(e).animationName") in ('none',), 'reduced motion'
        pg.keyboard.press('Escape')
        assert not L.errors, L.errors
        b.close()
    print('Apple UX: one primary per context, calm mode (+ toggle), materials, spring tokens + growing popovers, success tick, New workspace undo (no confirm), palette (fuzzy, how-tos, Handbook, CLI, recent, from Studio), Mission Guide surface, labels, reduced motion: passed')

if __name__ == '__main__':
    main()
