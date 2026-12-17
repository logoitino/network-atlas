"""Keep the inspector's Why? title and teaser readable, open and closed."""
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch


def verify(page, card):
    summary = card.locator('summary')
    for opened in (False, True):
        assert card.evaluate('(e)=>e.open') == opened
        result = summary.evaluate(r'''e=>{
          const lum=value=>{const rgb=value.match(/[\d.]+/g).slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
          const outer=getComputedStyle(e.parentElement).backgroundColor,box=e.getBoundingClientRect();
          const text=[...e.children].map(el=>{const style=getComputedStyle(el),bg=lum(style.backgroundColor==='rgba(0, 0, 0, 0)'?outer:style.backgroundColor),fg=lum(style.color),r=document.createRange();r.selectNodeContents(el);return {text:el.textContent.trim(),ratio:(Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05),within:[...r.getClientRects()].every(v=>v.left>=box.left-1&&v.right<=box.right+1&&v.bottom<=box.bottom+1)};});
          return {text, fits:e.scrollWidth<=e.clientWidth+1};
        }''')
        assert result['fits'] and all(t['within'] and t['ratio'] >= 4.5 for t in result['text']), (page.viewport_size, opened, result)
        summary.focus(); page.keyboard.press('Enter')
        if not opened: expect(card.locator('p').first).to_be_visible()
    expect(card.locator('p').first).not_to_be_visible()


with sync_playwright() as p:
    browser=launch(p); page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
    page.add_init_script("localStorage.setItem('network-atlas-level','expert')")
    lab=Lab(page); lab.load('Inter-VLAN routing'); lab.select_device('SW1')
    page.locator('.sel-toolbar button',has_text='Configure').first.click()
    card=page.locator('.insp-why details.why-chip').filter(has=page.locator('summary b',has_text='Why? VLANs')).first
    expect(card).to_be_visible()
    for width in (1440,390,320):
        page.set_viewport_size({'width':width,'height':900})
        expect(card).to_be_visible(); verify(page,card)
    assert not lab.errors,lab.errors
    browser.close()
print('Why? VLANs: full visible text, 4.5:1 contrast and keyboard disclosure in both states at 1440/390/320px')
