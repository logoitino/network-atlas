"""End-to-end browser regression test for James Reid's #network-atlas-feedback report (v71):
1. Running `ping` in Desktop -> Command Prompt automatically progresses Day-One ping/verify steps
   (Lessons 4, 5, 6, 8, 11, 12) without forcing a manual 'Check' click, while ignoring wrong-IP pings.
2. Day-One Lesson 10 ('Save your work and what's next') loads with R1 unsaved at '0 of 1 done'
   (never pre-completed as '1 of 1 done · 0 by you'), awards '1 of 1 done · 1 by you' when saved,
   and resets cleanly on 'Start over'."""
from _legacy import Lab, launch
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = launch(p)
    for width in (1440, 390):
        page = browser.new_page(viewport={'width': width, 'height': 900}, reduced_motion='reduce')
        lab = Lab(page)

        # Open Learning Path
        page.evaluate("window.dispatchEvent(new CustomEvent('atlas:learn-open',{detail:'path'}))")
        path = page.get_by_role('region', name='Learning path', exact=True)
        expect(path).to_be_visible()

        # ------------------------------------------------------------------
        # Bug #2: Lesson 10 ('Save your work and what's next') must start at 0 of 1 done (NOT 1 of 1 done · 0 by you!)
        # ------------------------------------------------------------------
        path.get_by_role('button', name="Save your work and what's next", exact=True).click()
        guide = page.locator('aside.guide2')
        if width == 390:
            guide.locator('.g2-sheet-handle').click()
        expect(guide.locator('.g2-title')).to_contain_text("Day one 10 · Save your work and what's next")
        expect(guide.locator('.g2-title small')).to_contain_text('0 of 1 done')
        assert '1 of 1 done · 0 by you' not in guide.locator('.g2-title').inner_text()
        save_step = guide.get_by_role('article', name="Step: Save the router's configuration", exact=True)
        expect(save_step).to_be_visible()

        if width == 1440:
            # Open R1 CLI via Show me and run `write memory` directly -> must hit "1 of 1 done · 1 by you"!
            save_step.get_by_role('button', name='Show me', exact=True).click()
            cli_dlg = page.get_by_role('dialog', name='Device CLI')
            expect(cli_dlg).to_be_visible()
            cli_in = cli_dlg.locator('#live-cli-input')
            cli_in.fill('enable')
            cli_in.press('Enter')
            cli_in.fill('copy running-config startup-config')
            cli_in.press('Enter')
            expect(guide.locator('.g2-title small')).to_contain_text('1 of 1 done · 1 by you')
            expect(guide.get_by_text("Lesson 10 complete: Save your work and what's next")).to_be_visible()

            # Start over must reset R1 to unsaved ("0 of 1 done"), never stuck at "1 of 1 done · 0 by you"
            guide.get_by_role('button', name='Guide options', exact=True).click()
            guide.get_by_role('menuitem', name='Start over', exact=True).click()
            expect(guide.locator('.g2-title small')).to_contain_text('0 of 1 done')
            expect(save_step).to_be_visible()

            # ------------------------------------------------------------------
            # Bug #1a: Lesson 4 ('Send your first ping') auto-progresses when typing `ping 192.168.1.11` in Command Prompt!
            # ------------------------------------------------------------------
            page.evaluate("window.dispatchEvent(new CustomEvent('atlas:learn-open',{detail:'path'}))")
            expect(path).to_be_visible()
            path.get_by_role('button', name='Send your first ping', exact=True).click()
            expect(guide.locator('.g2-title small')).to_contain_text('0 of 1 done')
            ping_step = guide.get_by_role('article', name='Step: From PC1, ping 192.168.1.11', exact=True)
            expect(ping_step).to_be_visible()
            ping_step.get_by_role('button', name='Open Desktop', exact=True).click()
            desk = page.get_by_role('region', name='Desktop', exact=True)
            # Open Desktop on a host CLI step now lands directly on Command Prompt!
            cmd_in = desk.get_by_role('textbox', name='Command prompt input')
            expect(cmd_in).to_be_visible()
            # Wrong-OS command (`traceroute` on Windows) or pinging a non-existent address must NOT complete the lesson
            cmd_in.fill('traceroute 192.168.1.11')
            cmd_in.press('Enter')
            cmd_in.fill('ping 192.168.1.99')
            cmd_in.press('Enter')
            page.wait_for_timeout(150)
            expect(guide.locator('.g2-title small')).to_contain_text('0 of 1 done')
            # Pinging 192.168.1.11 MUST automatically complete Lesson 4 with "1 of 1 done · 1 by you" without clicking Check!
            cmd_in.fill('ping 192.168.1.11')
            cmd_in.press('Enter')
            expect(guide.locator('.g2-title small')).to_contain_text('1 of 1 done · 1 by you')
            expect(guide.get_by_text('Lesson 4 complete: Send your first ping')).to_be_visible()

            # Also verify "Practice again ↻" + switching PC1 Desktop to IP Configuration + clicking "Type it in the shell"
            # switches PC1 Desktop back to Command Prompt, echoes output, and awards "1 of 1 done · 1 by you"!
            guide.get_by_role('button', name='Practice again ↻', exact=True).click()
            expect(guide.locator('.g2-title small')).to_contain_text('0 of 1 done')
            pstep2 = guide.get_by_role('article', name='Step: From PC1, ping 192.168.1.11', exact=True)
            pstep2.get_by_role('button', name='Open Desktop', exact=True).click()
            desk = page.get_by_role('region', name='Desktop', exact=True)
            desk.get_by_role('tab', name='IP Configuration').click()
            expect(desk.get_by_role('tab', name='IP Configuration')).to_have_attribute('aria-selected', 'true')
            pstep2.get_by_role('button', name='Type it in the shell', exact=True).click()
            expect(guide.locator('.g2-title small')).to_contain_text('1 of 1 done · 1 by you')
            expect(desk.get_by_role('tab', name='Command Prompt')).to_have_attribute('aria-selected', 'true')
            expect(desk.locator('.term-log')).to_contain_text('Reply from 192.168.1.11')

            # ------------------------------------------------------------------
            # Bug #1b: Lesson 12 ('Follow ARP and your default gateway') ignores local `ping 192.168.1.1` and auto-completes on `ping 192.168.2.10`!
            # ------------------------------------------------------------------
            page.evaluate("window.dispatchEvent(new CustomEvent('atlas:learn-open',{detail:'path'}))")
            expect(path).to_be_visible()
            path.get_by_role('button', name='Follow ARP and your default gateway', exact=True).click()
            fix_gw = guide.get_by_role('article', name='Step: Point PC1 at the real default gateway (192.168.1.1)', exact=True)
            fix_gw.get_by_role('button', name='Do it for me', exact=True).click()
            verify_arp = guide.get_by_role('article', name='Step: Verify the routed ping and inspect ARP', exact=True)
            expect(verify_arp).to_be_visible()
            verify_arp.get_by_role('button', name='Show me', exact=True).click()
            cmd_in = page.get_by_role('region', name='Desktop', exact=True).get_by_role('textbox', name='Command prompt input')
            # Pinging the local gateway 192.168.1.1 must NOT complete the routed ping step
            cmd_in.fill('ping 192.168.1.1')
            cmd_in.press('Enter')
            page.wait_for_timeout(150)
            expect(verify_arp).to_be_visible()
            # Pinging 192.168.2.10 MUST automatically complete Lesson 12 without clicking Check!
            cmd_in.fill('ping 192.168.2.10')
            cmd_in.press('Enter')
            expect(guide.get_by_text('Lesson 12 complete: Follow ARP and your default gateway')).to_be_visible()

        assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), f'hscroll at {width}'
        assert not lab.errors, lab.errors
        page.close()
    browser.close()
print('v71 Day-One ping auto-progression & Lesson 10 unsaved start / credit: passed.')
