"""v83: Visual Lab (#visuals) — interactive synchronized topology, expanding frame inspector & multi-vendor config studio.
Tests:
1. Open Visual Lab from Learn ▾, verify Access / Trunk / Native / Mismatch modes on Topic 1 (Video 1.mp4).
   - Access shows UNTAGGED frame & highlights `switchport mode access`
   - Trunk expands the 802.1Q VLAN 10 · 4B header block & highlights `switchport mode trunk`
   - Native shows NO TAG · NATIVE VLAN 99 & highlights `switchport trunk native vlan 99`
   - Mismatch shows red alert `SW2 puts it in VLAN 1 ✕` & `SAME FRAME · WRONG VLAN`
2. Switch vendor tabs (Cisco IOS -> Arista EOS -> Juniper Junos -> HPE Aruba AOS-CX) and verify highlighted lines update cleanly.
3. Switch across all 6 topics (L2 vs L3, NAT/PAT, STP, HSRP/VRRP, TCP & ACL) and verify Play/Pause/Prev/Next/Speed.
4. Click "Practice Trunks & VLANs in Live Bootcamp →" and verify direct handoff to Cisco CCNA Module 3.
5. Verify Dark mode (`data-look="dark"`) AND 390x844 phone (zero horizontal scroll, zero errors).
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/visual-lab.py"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

OUT = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')) / 'v83'
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    b = launch(p)

    # 1. Desktop (1440x900) Light look
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)
    pg.get_by_role('button', name='Learn ▾').click()
    pg.get_by_role('menuitem', name='Visual Lab — Access/Trunk, NAT, STP, HSRP, ACL').click()
    main = pg.locator('main.vl-page')
    expect(main).to_be_visible()

    # Access mode -> untagged frame + Cisco IOS config
    assert 'Access port: one VLAN only' in main.inner_text()
    assert 'UNTAGGED · PC → SW1' in main.inner_text()
    assert 'switchport mode access' in main.locator('.vl-code li.vl-hl-info').all_inner_texts()[1]

    # Trunk mode -> 802.1Q tag slides in + lines 6-7 highlighted emerald + packet centered on TRUNK Gi0/1!
    main.get_by_role('button', name='TRUNK', exact=True).click()
    pg.wait_for_timeout(120)
    assert '802.1Q' in main.locator('.vl-frame-strip').inner_text()
    assert 'VLAN 10 · 4B' in main.locator('.vl-frame-strip').inner_text()
    assert 'TAGGED · SW1 → SW2' in main.inner_text()
    assert 'switchport mode trunk' in ' '.join(main.locator('.vl-code li.vl-hl-ok').all_inner_texts())
    pg.screenshot(path=str(OUT / 'v83-trunk-light.png'))

    # Step through Trunk -> VLAN 20 -> VLAN 30
    main.get_by_role('button', name='Next step').click()
    assert 'SW2 reads the tag and strips it' in main.inner_text()
    main.get_by_role('button', name='Next step').click()
    assert 'VLAN 20 · 4B' in main.locator('.vl-frame-strip').inner_text()

    # Native mode -> untagged native 99
    main.get_by_role('button', name='NATIVE', exact=True).click()
    assert 'NO TAG · NATIVE VLAN 99' in main.inner_text()

    # Mismatch mode -> red VLAN 1 warning!
    main.get_by_role('button', name='MISMATCH!', exact=True).click()
    main.get_by_role('button', name='Next step').click()
    expect(main.locator('.vl-stage-alert')).to_contain_text('SW2 puts it in VLAN 1')
    assert 'SAME FRAME · WRONG VLAN' in main.inner_text()
    pg.screenshot(path=str(OUT / 'v83-mismatch-light.png'))

    # Switch vendor tabs -> Arista, Juniper, Aruba all highlight real vendor syntax
    main.get_by_role('tab', name='Juniper Junos').click()
    assert 'native-vlan-id 99' in main.locator('.vl-code li.vl-hl-danger').inner_text()
    main.get_by_role('tab', name='HPE Aruba AOS-CX').click()
    assert 'vlan trunk native 99' in main.locator('.vl-code li.vl-hl-danger').inner_text()
    main.get_by_role('tab', name='Arista EOS').click()
    assert 'switchport trunk native vlan 99' in main.locator('.vl-code li.vl-hl-danger').inner_text()

    # Exhaustive ALL-29-STEPS SVG geometry check at 1440x900:
    # 1) ZERO text overflows its own box, 2) ZERO node boxes overlap each other, 3) ZERO node boxes overlap ANY link label, 4) ZERO resting packets overlap ANY link label!
    check_geometry = '''() => {
      const bad = [];
      const hit = (a, b, pad = 0) => !(a.right <= b.left + pad || a.left >= b.right - pad || a.bottom <= b.top + pad || a.top >= b.bottom - pad);
      const nodes = [...document.querySelectorAll('svg.vl-svg g.vl-node')].map(g => ({
        name: g.textContent || '',
        rect: g.querySelector('rect').getBoundingClientRect(),
        texts: [...g.querySelectorAll('text')].map(t => ({txt: t.textContent, r: t.getBoundingClientRect()}))
      }));
      const labels = [...document.querySelectorAll('svg.vl-svg g.vl-link-label')].map(g => ({
        name: g.textContent || '',
        rect: g.querySelector('rect').getBoundingClientRect(),
        texts: [...g.querySelectorAll('text')].map(t => ({txt: t.textContent, r: t.getBoundingClientRect()}))
      }));
      const pkts = [...document.querySelectorAll('svg.vl-svg g.vl-pkt > rect')].map(r => r.getBoundingClientRect());
      for (const n of nodes) {
        for (const t of n.texts) {
          if (t.r.left < n.rect.left - 2 || t.r.right > n.rect.right + 2 || t.r.top < n.rect.top - 2 || t.r.bottom > n.rect.bottom + 2)
            bad.push(['node-overflow', t.txt]);
        }
      }
      for (const l of labels) {
        for (const t of l.texts) {
          if (t.r.left < l.rect.left - 2 || t.r.right > l.rect.right + 2) bad.push(['label-overflow', t.txt]);
        }
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          if (hit(nodes[i].rect, nodes[j].rect, 1)) bad.push(['node-node', nodes[i].name, nodes[j].name]);
        }
        for (const l of labels) {
          if (hit(nodes[i].rect, l.rect, 1)) bad.push(['node-label', nodes[i].name, l.name]);
        }
      }
      for (const p of pkts) {
        for (const l of labels) {
          if (hit(p, l.rect, 1)) bad.push(['pkt-label', l.name]);
        }
      }
      return bad;
    }'''
    total_steps = 0
    for title in ['Access vs Trunk vs Native VLAN', 'L2 Switching vs L3 Routing', 'NAT / PAT Overload', 'Spanning Tree (RSTP)', 'HSRP / VRRP Gateway Redundancy', 'TCP 3-Way Handshake']:
        main.locator('.vl-topic-strip button').filter(has_text=title).click()
        expect(main.locator('.vl-stage-card h2')).to_contain_text(title)
        mode_btns = main.locator('.vl-mode-bar button').all()
        for mb in mode_btns:
            mname = mb.inner_text()
            mb.click()
            dots = main.locator('.vl-step-dots button').all()
            for di, db in enumerate(dots):
                db.click()
                total_steps += 1
                ov = pg.evaluate(check_geometry)
                assert not ov, f'SVG overlap/overflow on {title} / {mname} step {di+1}: {ov}'
    assert total_steps >= 29, f'Expected >=29 visual steps checked, got {total_steps}'
    pg.screenshot(path=str(OUT / 'v83-tcp-acl.png'))

    # Blocker 4 check: ⌘K Universal Search switches topic LIVE while Visual Lab is already open!
    pg.get_by_role('button', name='Search', exact=False).click()
    pg.get_by_role('dialog', name='Command palette').locator('input').fill('Visual Lab: NAT')
    pg.wait_for_timeout(150)
    pg.get_by_role('option', name='Visual Lab: NAT / PAT Overload', exact=False).first.click()
    expect(main.locator('.vl-stage-card h2')).to_contain_text('NAT / PAT Overload')

    # Back -> Forward restores the exact topic (NAT / PAT Overload)
    pg.get_by_role('button', name='Back', exact=True).click()
    pg.wait_for_timeout(200)
    pg.get_by_role('button', name='Forward', exact=True).click()
    expect(main.locator('.vl-stage-card h2')).to_contain_text('NAT / PAT Overload')

    # Play works even under reduced_motion='reduce' (advances steps on timer!)
    main.locator('.vl-topic-strip button').filter(has_text='Access vs Trunk vs Native VLAN').click()
    main.get_by_role('button', name='1.5×', exact=True).click()
    main.get_by_role('button', name='▶ Play', exact=True).click()
    pg.wait_for_timeout(1900)
    assert 'Frames stay untagged' in main.inner_text(), 'Play must advance steps even under reduced motion'
    main.get_by_role('button', name='⏸ Pause', exact=True).click()

    # Verify HSRPv2 MAC on Cisco vs VRRP MAC on Arista/Juniper/Aruba
    main.locator('.vl-topic-strip button').filter(has_text='HSRP / VRRP Gateway Redundancy').click()
    main.get_by_role('tab', name='Cisco IOS').click()
    assert '0000.0c9f.f00a' in main.locator('.vl-frame-strip').inner_text()
    main.get_by_role('tab', name='Arista EOS').click()
    assert '0000.5e00.010a' in main.locator('.vl-frame-strip').inner_text()

    # Toggle Dark mode -> verify visual stage + chrome in dark look
    pg.evaluate("document.documentElement.dataset.look = 'dark'")
    main.locator('.vl-topic-strip button').filter(has_text='Access vs Trunk vs Native VLAN').click()
    main.get_by_role('button', name='TRUNK', exact=True).click()
    pg.wait_for_timeout(120)
    assert 'switchport mode trunk' in ' '.join(main.locator('.vl-code li.vl-hl-ok').all_inner_texts())
    pg.screenshot(path=str(OUT / 'v83-trunk-dark.png'))

    # Click "Practice Trunks & VLANs in Live Bootcamp →" -> jumps straight into Cisco CCNA Module 3!
    main.get_by_role('button', name='Practice Trunks & VLANs in Live Bootcamp →').click()
    expect(pg.locator('aside.bc-panel')).to_be_visible()
    assert '3. 802.1Q Trunks' in pg.locator('aside.bc-panel').inner_text()
    assert not L.errors, L.errors
    ctx.close()

    # 2. Phone (390x844): open via mobile menu, verify zero horizontal scroll AND active packet stays IN VIEW across ALL 29 steps!
    pctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce')
    ph = pctx.new_page(); LP = Lab(ph); ph.set_default_timeout(12000)
    ph.locator('.menu-burger').click()
    LP.menu('Learn', 'Visual Lab — Access/Trunk, NAT, STP, HSRP, ACL…')
    expect(ph.locator('main.vl-page')).to_be_visible()
    pmain = ph.locator('main.vl-page')
    check_phone_pkt = '''() => {
      const sc = document.querySelector('.vl-svg-scroll')?.getBoundingClientRect();
      const pkt = document.querySelector('svg.vl-svg g.vl-pkt > rect')?.getBoundingClientRect();
      if (!sc || !pkt) return 'missing';
      if (pkt.left < sc.left - 2 || pkt.right > sc.right + 2) return [Math.round(pkt.left), Math.round(pkt.right), Math.round(sc.left), Math.round(sc.right)];
      return null;
    }'''
    for title in ['Access vs Trunk vs Native VLAN', 'L2 Switching vs L3 Routing', 'NAT / PAT Overload', 'Spanning Tree (RSTP)', 'HSRP / VRRP Gateway Redundancy', 'TCP 3-Way Handshake']:
        pmain.locator('.vl-topic-strip button').filter(has_text=title).click()
        for mb in pmain.locator('.vl-mode-bar button').all():
            mb.click()
            for di, db in enumerate(pmain.locator('.vl-step-dots button').all()):
                db.click()
                ph.wait_for_timeout(40)
                miss = ph.evaluate(check_phone_pkt)
                assert not miss, f'Phone 390px packet clipped/offscreen on {title} step {di+1}: {miss}'
    assert LP.no_hscroll(), 'phone horizontal scroll in Visual Lab'
    ph.screenshot(path=str(OUT / 'v83-phone.png'))
    assert not LP.errors, LP.errors
    pctx.close()
    b.close()
print('visual-lab: 6 topics, Access/Trunk/Native/Mismatch, 4 vendors, dark mode, Bootcamp handoff & 390px phone: passed')
