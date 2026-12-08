"""v38 port names (browser): no internal slot id (Cu1, Fo2, Sk1, Pwr1, Mgmt0 …) reaches a person — visible text, title
tooltips and aria-labels are scanned on several labs with a device and a port selected (map card, port card, inspector)."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ID = r'(Cu|Fo|Sk|Ser|Se|Pwr|Con|Usb|Out|Mpo|Mgmt)\d+(?:/\d)?'
SCAN = r"""re=>{const R=new RegExp('(^|[^A-Za-z0-9/])('+re+')(?=$|[^A-Za-z0-9/])');const out=[];
 const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none';};
 const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
 while((n=walk.nextNode())){const t=n.textContent,p=n.parentElement;if(!t||!p||!vis(p)||p.closest('pre,code,.live-cli-log,.dc-log,script,style'))continue;const m=R.exec(t);if(m)out.push('text: '+t.trim().slice(0,90));}
 for(const e of document.querySelectorAll('[title],[aria-label]')){if(!vis(e)&&!(e instanceof SVGElement))continue;for(const a of ['title','aria-label']){const v=e.getAttribute(a);if(v&&R.exec(v))out.push(a+': '+v.slice(0,90));}}
 for(const t of document.querySelectorAll('svg title')){const v=t.textContent;if(v&&R.exec(v))out.push('svg title: '+v.slice(0,90));}
 return [...new Set(out)].slice(0,12);}"""

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        leaks = {}
        for lab, dev in [('Inter-VLAN routing', 'SW1'), ('Campus core / access', 'core-1'), ('Inter-VLAN routing', 'PC1')]:
            L.load(lab); pg.wait_for_timeout(900)
            L.select_device(dev); pg.wait_for_timeout(400)
            found = pg.evaluate(SCAN, ID)
            port = pg.locator(f'[data-port^="{L.dev(dev)["id"]}:"]').first
            port.click(); pg.wait_for_timeout(400)
            found += pg.evaluate(SCAN, ID)
            if found: leaks[f'{lab} / {dev}'] = sorted(set(found))
        assert not leaks, leaks
        assert not L.errors, L.errors
        b.close()
    print('Port names: no internal slot ids in visible text, tooltips or aria-labels: passed')

if __name__ == '__main__':
    main()
