"""Clipboard checks through the real app, including the suggested-commands panel."""
import re
from pathlib import Path
from urllib.parse import unquote, urlparse
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL


def selected(locator, value=None):
    expect(locator).to_be_focused()
    text, start, end = locator.evaluate('el=>[el.value,el.selectionStart,el.selectionEnd]')
    assert text and text[start:end] == text, (start, end, len(text))
    if value is not None:
        assert text == value, (text, value)
    return text


def sandbox_flows(browser):
    page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
    page.set_default_timeout(9000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    source=Path(unquote(urlparse(URL).path)).read_text()
    page.route('https://viewer.test/**',lambda r:r.fulfill(content_type='text/html',body='<iframe width="100%" height="768" style="border:0" sandbox="allow-scripts"></iframe>'))
    page.goto('https://viewer.test/');page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s',source)
    app=page.frame_locator('iframe')
    app.get_by_role('button',name='Load a starter lab',exact=True).click()
    sw=app.get_by_role('button',name='Select SW1',exact=True)
    expect(sw).to_be_visible()
    box=sw.bounding_box();page.mouse.click(box['x']+6,box['y']+box['height']/2)
    toolkit=app.get_by_role('region',name='Setup checklist',exact=True)
    toolkit.locator('.guide-cmd-toggle summary').click()
    block=toolkit.locator('.guide-cmds');text=block.locator('pre').inner_text()
    block.get_by_role('button',name='Copy',exact=True).click()
    selected(block.get_by_role('textbox',name='Commands to copy'),text)
    block.get_by_role('button',name='Copy',exact=True).click()
    selected(block.get_by_role('textbox',name='Commands to copy'),text)
    app.locator('.dock-inspector').get_by_role('tab',name='Config',exact=True).click()
    app.get_by_role('button',name='Quick setup (templates)',exact=True).click()
    app.locator('.tpl-card').first.click()
    tpl=app.locator('.tpl-form');expect(tpl.locator('pre')).to_be_visible()
    tpl.get_by_role('button',name='Copy',exact=True).click()
    selected(tpl.get_by_role('textbox',name='Template commands to copy'),tpl.locator('pre').inner_text())
    app.locator('nav.workspaces').get_by_role('button',name='Projects',exact=True).click()
    backup=app.get_by_role('button',name='Generate & Copy Backup Code',exact=True);backup.click()
    assert 'network-atlas-project' in selected(app.locator('#pf-backup-out'))
    app.get_by_role('button',name='Close projects & save files',exact=True).click()
    app.locator('nav.workspaces').get_by_role('button',name='Feedback',exact=True).click()
    dialog=app.get_by_role('dialog',name='Send Feedback & Report Bugs')
    links=dialog.get_by_role('button',name='Copy link',exact=True)
    for i in range(2):
        links.nth(i).click();assert selected(dialog.locator('#fb-copy-url')).startswith('https://')
    dialog.locator('.fb-helper-toggle').click()
    dialog.get_by_label('Short summary').fill('Clipboard regression fixture')
    dialog.get_by_label('What happened or what should improve?').fill('Verify local copy fallback only. Do not send.')
    dialog.get_by_role('button',name='Build Report',exact=False).click()
    dialog.get_by_role('button',name='Copy Text Only',exact=True).click()
    assert 'Clipboard regression fixture' in selected(dialog.get_by_label('Formatted feedback report'))
    # Capture popup intent without actually opening a shared service or sending any feedback.
    page.frames[-1].evaluate('window.open=(...args)=>{window.copyPopup=args[0];return null;}')
    for label, domain in [('Copy & Open Feedback Form','docs.google.com'),('Copy & Open #network-atlas-feedback','slack.com')]:
        dialog.get_by_role('button',name=label,exact=False).click()
        assert 'Clipboard regression fixture' in selected(dialog.get_by_label('Formatted feedback report'))
        assert domain in page.frames[-1].evaluate('window.copyPopup')
    assert re.search(r'Type \? for help\.\s*SW1>\s*$',app.locator('.live-cli-log').inner_text()),app.locator('.live-cli-log').inner_text()  # copying ran nothing: only the banner and an empty prompt
    assert not errors,errors
    page.close()


def guide_flows(browser):
    page=browser.new_page(viewport={'width':1280,'height':720},reduced_motion='reduce')
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>{throw Error('blocked');}}})")
    lab=Lab(page,'network/path')
    page.get_by_role('region',name='Learning path').get_by_role('button',name='Send your first ping',exact=True).click()
    guide=page.locator('aside.guide2')
    guide.get_by_role('button',name='Copy',exact=True).click()
    selected(guide.get_by_role('textbox',name='Commands to copy'),'ping 192.168.1.11')
    guide.get_by_role('button',name='Guide options').click()
    guide.get_by_role('menuitem',name='Copy checklist').click()
    assert '[ ] From PC1, ping 192.168.1.11' in selected(guide.get_by_role('textbox',name='Checklist to copy'))
    guide.get_by_role('button',name='Dismiss',exact=True).click()
    expect(guide.get_by_role('textbox',name='Checklist to copy')).to_have_count(0)
    assert not lab.errors,lab.errors
    page.close()


with sync_playwright() as p:
    browser = launch(p)
    for mode in ('denied','missing','success'):
        page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.set_default_timeout(8000)
        page.add_init_script(f'''Object.defineProperty(navigator,'clipboard',{{get:()=>({{
          denied:{{writeText:()=>Promise.reject(new DOMException('blocked','NotAllowedError'))}},
          missing:undefined,success:{{writeText:async(text)=>{{window.copiedText=text;}}}}
        }})['{mode}']}});''')
        lab = Lab(page); lab.load('Inter-VLAN routing'); lab.select_device('SW1')
        checklist = page.get_by_role('region', name='Setup checklist', exact=True)
        expect(checklist).to_be_visible()
        checklist.locator('.guide-cmd-toggle summary').click()
        block = checklist.locator('.guide-cmds')
        text = block.locator('pre').inner_text()
        block.get_by_role('button',name='Copy',exact=True).click()
        if mode=='success':
            expect(block.get_by_role('button',name='Copied',exact=True)).to_be_visible()
            assert page.evaluate('window.copiedText') == text
        else:
            selected(block.get_by_role('textbox',name='Commands to copy'),text)
            expect(block.get_by_role('button',name='Copied',exact=True)).to_have_count(0)
        expect(page.locator('.dock-inspector.is-cli')).to_have_count(0)
        assert not lab.errors,lab.errors
        page.close()
    guide_flows(browser)
    sandbox_flows(browser)
    browser.close()
print('Clipboard: suggested commands, guides, templates, project backup and feedback links/report; exact text on success or manual selection on denial')
