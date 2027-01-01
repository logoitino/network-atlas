"""v69 Browser E2E: Progressive top workspace bar (Network Builder #1, Plans inside Project Studio),
4-stage Learn menu, readable Build workflow contrast + Labs integration, and blank-canvas auto-tuck
(minimizing/tucking open menus, Build workflow, CLI/Inspector, Academy, and GuidePanel2 without cancelling state)."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright, expect


def empty_map_point(pg):
    return pg.evaluate("""()=>{
        const sv=document.querySelector('svg.builder-diagram');
        if(!sv)return null;
        const r=sv.getBoundingClientRect();
        for(let y=r.top+36;y<r.bottom-36;y+=18){
            for(let x=r.left+80;x<r.right-80;x+=18){
                const e=document.elementFromPoint(x,y);
                if(e&&(e===sv||e.getAttribute('data-bg')==='1'))return [x,y];
            }
        }
        return null;
    }""")


def main():
    with sync_playwright() as p:
        b = launch(p)
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        ctx.add_init_script("""
            if (!sessionStorage.getItem('v69_init')) {
                localStorage.setItem('atlas.onboarding.v1', JSON.stringify({tier:'all',experience:'engineer',firstRun:{step:6,done:true}}));
                localStorage.setItem('network-atlas-first-run', '1');
                localStorage.setItem('network-atlas-visited', '1');
                sessionStorage.setItem('v69_init', '1');
            }
        """)
        pg = ctx.new_page()
        L = Lab(pg, 'network')
        nav = pg.get_by_role('navigation', name='Lab workspaces')

        # 1. Top workspace bar progressive order: Network Builder first, Plans tucked into Project Studio
        top_btns = nav.evaluate("""n => [...n.querySelectorAll(':scope > button:not(.ws-more)')].map(b => b.getAttribute('aria-label') || b.textContent.trim())""")
        assert top_btns == ['Network Builder', 'Data Center', 'World', 'Project Studio', 'Exam Center'], f'unexpected top bar order: {top_btns}'
        assert nav.get_by_role('button', name='Plans', exact=True).count() == 0, 'Plans should live inside Project Studio, not as a top-bar button'

        # 2. Learn ▾ menu organized into 4 progressive stages
        nav.locator('.learn-menu > button').click()
        secs = pg.locator('.learn-pop .learn-sec').all_inner_texts()
        assert len(secs) == 4 and '01' in secs[0] and '04' in secs[3], f'expected 4 progressive Learn stages, got: {secs}'
        expect(pg.locator('.learn-pop').get_by_role('menuitem', name='Guided exercises', exact=True)).to_be_visible()
        pg.keyboard.press('Escape')

        # 3. Project Studio <-> Floor Plans (#plans) integration
        nav.get_by_role('button', name='Project Studio', exact=True).click()
        st = pg.get_by_role('main', name='Project Studio')
        expect(st).to_be_visible()
        st.get_by_role('group', name='Studio workspace').get_by_role('button', name='Floor Plans').click()
        expect(pg.locator('.plans')).to_be_visible()
        expect(pg.locator('main.builder h1')).to_have_text('Plans')
        expect(nav.get_by_role('button', name='Project Studio', exact=True)).to_have_attribute('aria-pressed', 'true')
        pg.get_by_role('group', name='Studio workspace').get_by_role('button', name='Studio', exact=True).click()
        expect(pg.get_by_role('main', name='Project Studio')).to_be_visible()
        nav.get_by_role('button', name='Network Builder', exact=True).click()
        expect(pg.locator('main.builder h1')).to_have_text('Network Builder')

        # 4. Build workflow contrast + Labs integration + blank-canvas auto-tuck WITHOUT cancelling state
        L.load('VLAN trunk challenge')
        L.more('Cable inspector')
        dock = pg.get_by_role('complementary', name='Build workflow')
        expect(dock).to_be_visible()
        # Verify heading contrast on dark #12212a background is light (#ecf6f8 -> rgb(236, 246, 248))
        h2_rgb = dock.locator('h2').first.evaluate('el => getComputedStyle(el).color')
        nums = [int(x) for x in re.findall(r'\d+', h2_rgb)[:3]]
        assert sum(nums) > 600, f'expected light high-contrast heading inside dark Build workflow, got {h2_rgb}'

        pg.get_by_label('Cable to inspect').select_option(index=2)
        assert 'Carrier up' in pg.locator('.inspect-result').inner_text()

        # Click blank space on Network Builder canvas -> Build workflow tucks away, state NOT cancelled, Resume pill appears!
        pt = empty_map_point(pg)
        assert pt, 'expected an empty map point'
        pg.mouse.click(*pt)
        pg.wait_for_timeout(200)
        expect(dock).to_have_count(0)
        resume_btn = pg.locator('.tucked-pill')
        expect(resume_btn).to_be_visible()
        expect(resume_btn).to_contain_text('Build workflow')
        resume_btn.click()
        expect(dock).to_be_visible()
        assert 'Carrier up' in pg.locator('.inspect-result').inner_text(), 'tucked Build workflow must keep selected cable state intact'
        # Tuck again via blank canvas click
        pt = empty_map_point(pg)
        pg.mouse.click(*pt)
        expect(dock).to_have_count(0)

        # 5. Guided walkthrough (GuidePanel2) collapses to slim rail on blank-canvas click without cancelling
        L.learn('Learning path'); pg.get_by_role('region', name='Learning path').get_by_role('button', name=re.compile('What is a network')).first.click()
        pg.wait_for_timeout(350)
        g2 = pg.locator('aside.guide2')
        expect(g2).to_be_visible()
        assert 'g2-collapsed' not in (g2.get_attribute('class') or '')
        pt = empty_map_point(pg)
        assert pt
        pg.mouse.click(*pt)
        pg.wait_for_timeout(250)
        expect(g2).to_be_visible()
        assert 'g2-collapsed' in (g2.get_attribute('class') or ''), 'blank-canvas click should collapse GuidePanel2 to its slim rail without cancelling'
        g2.locator('.g2-rail').click()
        pg.wait_for_timeout(200)
        assert 'g2-collapsed' not in (g2.get_attribute('class') or ''), 'clicking rail expands GuidePanel2 right back'

        # 6. Overlay learning drawer (Troubleshooting Academy) tucks on blank-canvas click and resumes via pill
        nav.locator('.learn-menu > button').click()
        pg.locator('.learn-pop').get_by_role('menuitem', name=re.compile('^Troubleshooting Academy')).click()
        pg.wait_for_timeout(300)
        expect(pg.locator('.learn-host-wrap')).to_be_visible()
        pt = empty_map_point(pg)
        if pt:
            pg.mouse.click(*pt)
            pg.wait_for_timeout(250)
            expect(pg.locator('.learn-host-wrap')).to_have_count(0)
            expect(pg.locator('.tucked-pill')).to_contain_text('Troubleshooting Academy')
            pg.locator('.tucked-pill').click()
            expect(pg.locator('.learn-host-wrap')).to_be_visible()
            pg.keyboard.press('Escape')

        # 7. 390x844 mobile zero horizontal scroll
        pg.set_viewport_size({'width': 390, 'height': 844})
        pg.wait_for_timeout(300)
        assert L.no_hscroll(), 'expected zero horizontal scroll at 390px width'
        assert not L.errors, L.errors
        ctx.close()

        # 8. Sandboxed iframe (`sandbox="allow-scripts"` srcdoc) check
        spg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        sb_errs = []; spg.on('pageerror', lambda e: sb_errs.append(str(e)))
        html_path = Path(os.environ.get('ATLAS_HTML') or (Path(__file__).resolve().parents[1] / 'network-atlas-uplink-pilot.html'))
        html_src = html_path.read_text(encoding='utf-8')
        spg.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
        spg.goto('https://viewer.test/')
        spg.locator('iframe').evaluate('(f, s) => { f.srcdoc = s; }', html_src)
        fl = spg.frame_locator('iframe')
        expect(fl.locator('main.builder')).to_be_visible(timeout=20000)
        sb_nav = fl.get_by_role('navigation', name='Lab workspaces')
        sb_first = sb_nav.locator(':scope > button:not(.ws-more)').first
        expect(sb_first).to_have_attribute('aria-label', 'Network Builder')
        assert not sb_errs, sb_errs
        b.close()
    print('v69 Progressive menus, Plans in Project Studio, readable Build workflow & blank-canvas auto-tuck: passed')


if __name__ == '__main__':
    main()
