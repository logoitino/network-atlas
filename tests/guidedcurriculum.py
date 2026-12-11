"""Guided curriculum: browse chapter checklists on desktop and phone, then repair and verify on desktop."""
from _legacy import Lab, launch
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = launch(p)
    for width in (1440, 390):
        page = browser.new_page(viewport={'width': width, 'height': 900}, reduced_motion='reduce')
        lab = Lab(page)
        page.evaluate("window.dispatchEvent(new CustomEvent('atlas:learn-open',{detail:'path'}))")
        path = page.get_by_role('region', name='Learning path', exact=True)
        expect(path).to_be_visible()
        expect(path.get_by_role('button', name='Next: What is a network? ▸')).to_be_visible()
        expect(path.get_by_role('list', name='Day one checklist')).to_be_visible()
        expect(path.get_by_role('button', name='Follow ARP and your default gateway', exact=True)).to_be_visible()
        expect(path.get_by_text('After Day one: Home', exact=True)).to_be_visible()
        chapter = path.locator('summary').filter(has_text='Expert')
        chapter.focus()
        page.keyboard.press('Enter')
        expect(path.get_by_role('button', name='How-to: BGP traffic engineering')).to_be_visible()
        assert path.evaluate('(e) => e.scrollWidth <= e.clientWidth + 1'), 'learning path overflows horizontally'
        if width == 1440:
            path.get_by_role('button', name='Repair your first network', exact=True).click()
            guide = page.locator('aside.guide2')
            step = lambda title: guide.get_by_role('article', name=f'Step: {title}', exact=True)
            repair = step('Put both computers on the same network')
            expect(repair).to_be_visible()
            expect(repair.get_by_role('button', name='Mark done', exact=True)).to_have_count(0)
            repair.get_by_role('button', name='Check', exact=True).click()
            expect(repair.get_by_role('status').filter(has_text='192.168.2.11')).to_be_visible()
            repair.get_by_role('button', name='Do it for me', exact=True).first.click()
            verify = step('Verify the repair with ping')
            expect(verify).to_be_visible()
            expect(verify.get_by_role('button', name='Mark done', exact=True)).to_have_count(0)
            verify.get_by_role('button', name='Check', exact=True).click()
            expect(guide.get_by_text('Lesson 11 complete: Repair your first network')).to_be_visible()
            guide.get_by_role('button', name='Back to path', exact=True).click()
            expect(path).to_be_visible()
            path.locator('summary').filter(has_text='Campus').click()
            path.get_by_role('button', name='Protocol lab: LACP vs STP', exact=True).click()
            protocol = page.get_by_role('region', name='Protocol lab', exact=True)
            expect(protocol.locator('.plab-goals button.is-on')).to_contain_text('Two links between two switches')
            protocol.get_by_role('button', name='Close protocol lab').click()
            page.evaluate("window.dispatchEvent(new CustomEvent('atlas:learn-open',{detail:'path'}))")
            expect(path).to_be_visible()
            path.locator('summary').filter(has_text='Small office').click()
            path.get_by_role('button', name='Secure device access with SSH', exact=True).click()
            # Opening the exercise writes its initial result; it must not overwrite Day one progress.
            page.wait_for_function("""() => Boolean(JSON.parse(localStorage.getItem('network-atlas-progress-v1')||'{}').exercises?.['secure-ssh'])""")
            progress = page.evaluate("JSON.parse(localStorage.getItem('network-atlas-progress-v1')||'{}')")
            assert 'repair' in progress.get('learn', {}).get('dayOne', []), progress
        assert not lab.errors, lab.errors
        page.close()
    browser.close()
print('Guided curriculum: chapter navigation, repair, and verified completion passed.')
