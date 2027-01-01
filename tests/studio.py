"""v46 Project Studio + Field Handbook + Pro tips (browser): the Project Studio tab and File ▸ New project… open the
workspace; the stepper walks Plan → Design → Materials → Build → Execute → Handover (requirements change the design and
materials; design checks pass/warn/fail with Why → Handbook; Build checklists count; Execute "Do it for me" runs on the live
board; Handover exports the pack); Open in Network Builder loads the design; Learn ▸ Field Handbook searches and filters;
Pro tip chips in the tray, inspector, guide step and DC floor plan open their tip."""
import os, re, sys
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
        ws = pg.get_by_role('navigation', name='Lab workspaces')
        # File ▸ New project… opens the Studio on a fresh project
        L.menu('File', 'New project… (Project Studio)'); pg.wait_for_timeout(600)
        st = pg.get_by_role('main', name='Project Studio'); expect(st).to_be_visible()
        expect(ws.get_by_role('button', name='Project Studio')).to_have_attribute('aria-pressed', 'true')
        steps = st.get_by_role('complementary', name='Project steps')
        expect(steps.locator('.st-step')).to_have_count(6)
        expect(st.get_by_role('heading', name='Plan', exact=True)).to_be_visible()
        # Plan: requirements drive the design
        # v46 QA P1-6: three questions up front; everything else is chosen for you, with the reason, under More options
        assert st.locator('.st-quick > fieldset, .st-quick > label').count() == 3, 'three inputs'
        more = st.locator('details.st-more'); expect(more).not_to_have_attribute('open', ''); more.locator('summary').click()
        assert st.locator('details.st-more .st-why-line').count() >= 5 and st.get_by_role('list', name='Chosen for you').count() == 0, 'one list: each field with its reason'
        assert st.get_by_label('Redundancy', exact=True).count() == 1
        # v45 QA P1-10: each project type brings its own defaults (a home is a few people, not 40)
        st.get_by_text('Home', exact=True).click(); pg.wait_for_timeout(150); assert int(st.get_by_label('People', exact=True).input_value()) <= 6, st.get_by_label('People', exact=True).input_value()
        st.get_by_text('Campus', exact=True).click(); pg.wait_for_timeout(150); assert int(st.get_by_label('People', exact=True).input_value()) >= 100
        st.get_by_label('People', exact=True).fill('77'); st.get_by_text('Branch', exact=True).click(); pg.wait_for_timeout(150); assert st.get_by_label('People', exact=True).input_value() == '77', 'what the user typed is kept'
        st.get_by_label('Project name', exact=True).fill('Riverside branch'); st.get_by_text('Campus', exact=True).click()
        st.get_by_label('People', exact=True).fill('300'); st.get_by_label('Wired drops', exact=True).fill('260')
        st.get_by_label('Redundancy', exact=True).select_option('none')
        pg.screenshot(path=str(ART / 'atlas-v46-studio-plan.png'))
        st.get_by_role('button', name='Design →', exact=True).click(); pg.wait_for_timeout(300)
        expect(st.get_by_role('heading', name='Design', exact=True)).to_be_visible()
        acc = sum(int(t) for t in st.locator('.st-table tr', has_text=re.compile('access switch', re.I)).locator('td.n').all_inner_texts()); assert acc >= 6, acc  # 260 drops
        expect(st.locator('.st-checks li.st-warn')).not_to_have_count(0)
        # Why? → Handbook card
        st.locator('.st-checks li.st-warn .st-why').first.click(); pg.wait_for_timeout(300)
        hb = pg.get_by_role('region', name='Field Handbook'); expect(hb).to_be_visible(); expect(hb.locator('.hb-list > li.open')).to_have_count(1)
        pg.screenshot(path=str(ART / 'atlas-v46-studio-why.png')); hb.get_by_role('button', name='Close Field Handbook').click()
        pg.screenshot(path=str(ART / 'atlas-v46-studio-design.png'))
        # Materials / Build / Execute / Handover
        st.get_by_role('button', name='Materials →').click(); expect(st.locator('.st-table tbody tr')).not_to_have_count(0)
        assert any('Cat6A' in t for t in st.locator('.st-table tbody td:first-child').all_inner_texts())
        pg.screenshot(path=str(ART / 'atlas-v46-studio-materials.png'))
        st.get_by_role('button', name='Build →').click(); box = st.locator('.st-col input[type=checkbox]').first; box.check()
        expect(steps.locator('.st-step', has_text='Build')).to_contain_text(re.compile(r'1/\d+ checks'))
        st.get_by_role('button', name='Execute →').click(); expect(st.locator('.st-mop')).not_to_have_count(0)
        expect(st.locator('.st-cmds').first).not_to_be_empty()
        pg.screenshot(path=str(ART / 'atlas-v46-studio-execute.png'))
        st.get_by_role('button', name='Handover →').click()
        with pg.expect_download() as dl: st.get_by_role('button', name='Export project pack (.zip)').click()
        assert dl.value.suggested_filename == 'riverside-branch-project-pack.zip', dl.value.suggested_filename
        zp = dl.value.path(); import zipfile; names = zipfile.ZipFile(zp).namelist(); assert any(n.startswith('project/') for n in names) and len(names) > 5, names[:8]
        with pg.expect_download() as dl2: st.get_by_role('button', name='Summary (Markdown)').click()
        assert dl2.value.suggested_filename.endswith('.md')
        # the project is kept across workspaces
        ws.get_by_role('button', name='Network Builder').click(); pg.wait_for_timeout(500); ws.get_by_role('button', name='Project Studio').click(); pg.wait_for_timeout(400)
        expect(pg.get_by_role('main', name='Project Studio')).to_contain_text('Riverside branch')
        # Design ▸ Open in Network Builder loads the design; Execute ▸ Do it for me runs on the live board
        st = pg.get_by_role('main', name='Project Studio'); st.locator('.st-step', has_text='Design').click(); pg.wait_for_timeout(300)
        st.get_by_role('button', name='Open in Network Builder').click(); pg.wait_for_timeout(1200)
        assert pg.url.endswith('#network') and len(L.board()['devices']) >= 20, len(L.board()['devices'])  # the planned board
        ws.get_by_role('button', name='Project Studio').click(); pg.wait_for_timeout(400)
        st = pg.get_by_role('main', name='Project Studio'); st.locator('.st-step', has_text='Execute').click(); pg.wait_for_timeout(300)
        mopdev = st.locator('.st-mop').first.locator('.st-mop-head small').first.inner_text().replace('on ', '').strip()
        st.locator('.st-mop').first.get_by_role('button', name='Do it for me').first.click()
        # the run happens on the live board: the Builder opens and the device takes the new hostname
        pg.wait_for_function("()=>location.hash==='#network'", timeout=8000); pg.wait_for_timeout(1500)
        mop_dev = mopdev
        assert any(d['name'] == mop_dev for d in L.board()['devices']), (mop_dev, [d['name'] for d in L.board()['devices']][:8])
        expect(pg.locator('.hud-status').first).not_to_be_empty()
        pg.screenshot(path=str(ART / 'atlas-v46-mop-ran.png'))
        # Learn ▸ Field Handbook: search + filters
        L.menu('Learn', 'Field Handbook — tips from home to data center…'); pg.wait_for_timeout(500)
        hb = pg.get_by_role('region', name='Field Handbook'); expect(hb).to_be_visible()
        n_all = hb.locator('.hb-list > li').count(); hb.get_by_label('Search the Handbook').fill('optics'); pg.wait_for_timeout(200)
        assert 0 < hb.locator('.hb-list > li').count() < n_all
        hb.get_by_label('Search the Handbook').fill(''); hb.get_by_role('group', name='Phase').get_by_role('button', name='Execute').click(); pg.wait_for_timeout(200)
        assert all('Execute' in t for t in hb.locator('.hb-meta').all_inner_texts())
        hb.locator('.hb-title').first.click(); expect(hb.locator('.hb-body')).to_be_visible()
        assert hb.get_by_label('Search the Handbook').evaluate("e=>getComputedStyle(e).backgroundColor") == 'rgb(255, 255, 255)'
        pg.screenshot(path=str(ART / 'atlas-v46-handbook.png'))
        # the real Handbook (learn): rules / pitfalls / vendor notes, and a "Do it in the app" link opens the tool
        hb.get_by_role('group', name='Phase').get_by_role('button', name='Execute').click(); hb.get_by_label('Search the Handbook').fill('dual isp'); pg.wait_for_timeout(200)  # toggles the Execute filter off again
        first = hb.locator('.hb-list > li').first; first.locator('.hb-title').click() if not first.locator('.hb-body').count() else None
        link = hb.locator('.hb-links button', has_text=re.compile('how-to', re.I)).first
        assert link.count(), 'a card with a how-to link'
        if link.count():
            link.click(); pg.wait_for_timeout(1500); expect(pg.locator('aside.guide2')).to_be_visible()
            expect(pg.locator('aside.guide2 .g2-card h3 .pro-tip-chip')).to_be_visible()  # Pro tip on the guide step
            pg.screenshot(path=str(ART / 'atlas-v46-handbook-link.png'))
            L.menu('Learn', 'Field Handbook — tips from home to data center…'); pg.wait_for_timeout(400); hb = pg.get_by_role('region', name='Field Handbook')
            # v49: cited cards carry a fidelity badge beside their title (verified / simplified / not yet verified, with the source)
            # Navigation now restores the previous query. Check cited cards across the full library.
            expect(hb.get_by_label('Search the Handbook')).to_have_value('dual isp')
            hb.get_by_label('Search the Handbook').fill('')
            expect(hb.locator('.hb-fid .fid').first).to_be_attached()
            assert hb.locator('.hb-fid .fid').count() >= 1, 'fidelity badges on cited Handbook cards'
        hb.get_by_role('button', name='Close Field Handbook').click(); pg.wait_for_timeout(300)
        # Pro tips: tray, inspector
        tip = pg.locator('.device-tray .pro-tip-chip').first; expect(tip).to_be_visible(); tip.click()
        expect(pg.get_by_role('note', name='Pro tip')).to_be_visible(); pg.get_by_role('note', name='Pro tip').get_by_role('button', name='More in the Handbook').click(); pg.wait_for_timeout(400)
        expect(pg.get_by_role('region', name='Field Handbook').locator('.hb-list > li.open')).to_have_count(1)
        assert pg.locator('nav.breadcrumb li').last.inner_text().strip() == 'Field Handbook'
        pg.get_by_role('button', name='Close Field Handbook').click()
        dv = L.board()['devices'][0]; pg.locator(f'[data-device="{dv["id"]}"]').first.click(button='right'); pg.wait_for_timeout(300)
        pg.locator('.context-menu').get_by_role('menuitem', name=re.compile('^Configure|^Desktop|^Power')).first.click(); pg.wait_for_timeout(600)
        expect(pg.locator('.dock-inspector .pro-tip-chip')).to_be_visible()
        pg.screenshot(path=str(ART / 'atlas-v46-protip-inspector.png'))
        # v47: a saved-format board (localStorage JSON) handed to the Builder opens cleanly (hydrated by the workspace loader)
        L.load('Campus core / access'); pg.wait_for_timeout(600); saved = pg.evaluate("localStorage.getItem('network-atlas-builder-v1')")
        L.menu('File', 'New workspace'); pg.wait_for_timeout(300)
        pg.evaluate("j=>window.dispatchEvent(new CustomEvent('atlas:studio-open',{detail:{lab:JSON.parse(j),name:'Saved'}}))", saved); pg.wait_for_timeout(900)
        assert len(L.board()['devices']) >= 5 and not L.errors, (len(L.board()['devices']), L.errors)
        assert not L.errors, L.errors
        b.close()
    print('Project Studio: New project, 6-step stepper, requirements → design/materials, checks + Why, build progress, MOP commands, pack export, kept across workspaces, Open in Builder, Do it for me; Field Handbook search/filters; Handbook links open tools; Pro tips (tray, inspector, guide step): passed')

if __name__ == '__main__':
    main()
