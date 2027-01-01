"""Is all text readable? Opens every screen, menu and pop-up and measures each piece of visible text against what is really behind it.
Report of 2026-12-29 (#network-atlas-feedback): the lesson names in the learning path were near-white on white. The app's base button is
light-on-dark, so a light panel that clears a button's background without setting a text colour makes it unreadable.

Limits: 4.5:1 for text (3:1 when large or bold large), 3:1 for controls that cannot be used right now. Checked at rest and with the pointer
on it. Usage: python3 tests/readable-text.py [screenshot-dir]  ·  ATLAS_THEME=dark measures the dark look,
ATLAS_READ=desktop|phone runs one size, ATLAS_ONLY=<text> matching states."""
import json, os, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, URL
from playwright.sync_api import sync_playwright

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
ONLY = os.environ.get('ATLAS_ONLY', '')
THEME = os.environ.get('ATLAS_THEME', 'light')   # ATLAS_THEME=dark measures the dark look

AUDIT = r"""(hover)=>{
 const P=c=>{const m=c.match(/[\d.]+(?:e-?\d+)?/g);if(!m)return[0,0,0,0];let v=m.map(Number);if(/^color\(srgb/.test(c))v=[v[0]*255,v[1]*255,v[2]*255,v[3]??1];return[v[0],v[1],v[2],v[3]??1];};
 const over=(a,b)=>{const k=a[3]+b[3]*(1-a[3]);if(!k)return[0,0,0,0];return[0,1,2].map(i=>(a[i]*a[3]+b[i]*b[3]*(1-a[3]))/k).concat(k);};
 const L=c=>{const f=c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*f[0]+.7152*f[1]+.0722*f[2];};
 const R=(a,b)=>{const x=L(a),y=L(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 const opa=e=>{let o=1;for(let x=e;x;x=x.parentElement)o*=+getComputedStyle(x).opacity;return o;};
 if(!window.__still){window.__still=1;document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'*,*::before,*::after{transition:none!important}.q-hit *{pointer-events:auto!important}'}));}
 document.documentElement.classList.add('q-hit'); // so that elements that ignore the pointer are seen too, in paint order
 // every way :hover can look, without moving the pointer
 if(hover&&!window.__fh){window.__fh=1;for(const s of [...document.styleSheets]){let rs;try{rs=s.cssRules}catch{continue}const walk=(o)=>{const r=o.cssRules;for(let i=r.length-1;i>=0;i--){if(r[i].cssRules&&!r[i].selectorText){walk(r[i]);continue;}if(r[i].selectorText?.includes(':hover'))try{o.insertRule(r[i].cssText.replaceAll(':hover','.fh'),i+1)}catch{}}};walk(s);}}
 const ctl='button,a,summary,[role=button],[role=option],[role=menuitem],[role=tab],tr,li';
 document.querySelectorAll('.fh').forEach(e=>e.classList.remove('fh'));if(hover)document.querySelectorAll(ctl).forEach(e=>e.classList.add('fh'));
 const back=(x,y,el)=>{ // paint from the back: everything under this point, then up to the text's own element
  const all=document.elementsFromPoint(x,y),i=all.findIndex(e=>e===el||el.contains(e));if(i<0)return null; // scrolled or cut out of view
  for(const e of all.slice(0,i)){if(e.contains(el))continue;const s=getComputedStyle(e),r=e.getBoundingClientRect(),o=opa(e); // is something painted over it?
   const a=/^(CANVAS|IMG|VIDEO)$/i.test(e.tagName)||(s.backgroundImage!=='none'&&!/^(linear|radial)/.test(s.backgroundImage))?1:e instanceof SVGElement&&!(e instanceof SVGSVGElement)?(/^(text|tspan|g|a|line)$/i.test(e.tagName)?0:s.fill.startsWith('url')?1:P(s.fill)[3]*+s.fillOpacity):P(s.backgroundColor)[3];
   if(a*o>.5||(a*o>.08&&r.width*r.height>innerWidth*innerHeight*.9))return null;} // a panel, or the shade behind a dialog
  const st=all.slice(i);
  let bg=[255,255,255,1],soft=false;const root=getComputedStyle(document.documentElement).backgroundColor,body=getComputedStyle(document.body).backgroundColor;bg=over(P(body),over(P(root),bg));
  for(const e of st.slice().reverse()){if(e===document.documentElement||e===document.body)continue;const s=getComputedStyle(e);
   if(/^(CANVAS|IMG|VIDEO)$/i.test(e.tagName)){soft=true;continue;}
   let c;if(e instanceof SVGElement&&!(e instanceof SVGSVGElement)){if(/^(text|tspan|g|a)$/i.test(e.tagName))continue;if(/^line$/i.test(e.tagName))continue;if(/image/i.test(e.tagName)){soft=true;continue;}if(s.fill.startsWith('url')){const f=document.getElementById(s.fill.match(/#([^")]+)/)?.[1])?.querySelector('rect,stop');if(!f){soft=true;continue;}const q=getComputedStyle(f);c=P(f.tagName==='stop'?q.stopColor:q.fill);}else c=P(s.fill);c[3]*=+s.fillOpacity;}
   else{c=P(s.backgroundColor);if(s.backgroundImage!=='none'){const g=s.backgroundImage.match(/rgba?\([^)]*\)|color\([^)]*\)/g);if(g&&!/url\(/.test(s.backgroundImage)){const m=g.map(P),a=m.reduce((q,v)=>q+v[3],0)/m.length;if(a)c=over([0,1,2].map(k=>m.reduce((q,v)=>q+v[k]*v[3],0)/(a*m.length)).concat(a),c);}else soft=true;}}
   c[3]*=opa(e);bg=over(c,bg);}
  return{bg,soft};};
 const sel=e=>{const n=x=>x.tagName.toLowerCase()+(typeof x.className==='string'?x.className:x.className?.baseVal??'').trim().split(/\s+/).filter(c=>c&&c!=='fh').map(c=>'.'+c).join('');const a=[];for(let x=e;x&&x!==document.body&&a.length<4;x=x.parentElement)a.unshift(n(x));return a.join(' > ');};
 const out=[],check=(el,text,r,fg0,cs)=>{
  if(r.width<2||r.height<4||r.right<0||r.bottom<0||r.left>innerWidth||r.top>innerHeight)return;
  let b=null;for(const [fx,fy] of [[.5,.5],[.15,.5],[.85,.5]]){const x=Math.min(innerWidth-1,Math.max(0,r.left+r.width*fx)),y=Math.min(innerHeight-1,Math.max(0,r.top+r.height*fy));b=back(x,y,el);if(b)break;}
  if(!b)return;const o=opa(el);if(o<.05)return;const svg=el instanceof SVGElement;if(svg&&(r.height<9||el.closest('.faceplate')))return; // print on a drawing of the hardware
  if(svg&&/stroke/.test(cs.paintOrder)&&parseFloat(cs.strokeWidth)>=parseFloat(cs.fontSize)*.15&&cs.stroke!=='none')b.bg=over(P(cs.stroke),b.bg);const fg=over([fg0[0],fg0[1],fg0[2],fg0[3]*o],b.bg),ratio=R(fg,b.bg),size=parseFloat(cs.fontSize),bold=+cs.fontWeight>=700;
  const off=!!el.closest(':disabled,[aria-disabled=true]'),need=off||size>=24||(size>=18.66&&bold)?3:4.5;
  if(ratio<need)out.push({ratio:+ratio.toFixed(2),need,text:text.slice(0,60),sel:sel(el),fg:fg.slice(0,3).map(Math.round).join(),bg:b.bg.slice(0,3).map(Math.round).join(),size,off,soft:b.soft,hover:!!hover});};
 const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n,count=0;
 while(n=w.nextNode()){const t=n.data.trim(),el=n.parentElement;if(!t||!el||/^(SCRIPT|STYLE|TITLE|DESC|OPTION|NOSCRIPT)$/i.test(el.tagName))continue;if(hover&&!el.closest(ctl))continue;const cs=getComputedStyle(el);if(cs.visibility!=='visible'||cs.display==='none')continue;
  if(!/[\p{L}\p{N}]/u.test(t)&&/[\p{L}\p{N}]/u.test(el.closest('button,a,summary,[role=button]')?.textContent??'a'))continue; // arrows and bullets next to words are decoration; a × alone on a button is its label
  const g=document.createRange();g.selectNodeContents(n);const r=[...g.getClientRects()].find(q=>q.width>1)??g.getBoundingClientRect();count++;
  check(el,t,r,P(el instanceof SVGElement?cs.fill:cs.color),cs);}
 if(!hover)for(const e of document.querySelectorAll('input,textarea,select')){const r=e.getBoundingClientRect(),cs=getComputedStyle(e);if(cs.visibility!=='visible'||/checkbox|radio|range|color|file/.test(e.type))continue;
  if(e.tagName==='SELECT'){check(e,'select: '+(e.selectedOptions[0]?.text??''),r,P(cs.color),cs);continue;}
  if(e.value)check(e,'value: '+e.value,r,P(cs.color),cs);else if(e.placeholder)check(e,'placeholder: '+e.placeholder,r,P(getComputedStyle(e,'::placeholder').color),cs);}
 document.documentElement.classList.remove('q-hit');document.querySelectorAll('.fh').forEach(e=>e.classList.remove('fh'));
 return{count,out};}"""

SCREENS = ['start', 'network', 'datacenter', 'world', 'plans', 'studio', 'studio/plan', 'studio/design', 'studio/materials', 'studio/build', 'studio/execute', 'studio/handover', 'exams', 'exercises', 'guided', 'arcade', 'optics', 'visuals', 'career',
           'network/path', 'network/protolab', 'network/academy', 'network/handbook', 'network/drills', 'network/coach', 'network/ccna']
SKIP = ('Import', 'Export', 'Atlas project', 'Save', 'Open project', 'Print')   # file pickers and downloads
CAMPUS, POD = 'Campus core / access', 'OCP 4-plane Clos pod'

class Crawl:
    def __init__(s, browser, tag, w, h):
        s.tag, s.b, s.size, s.found, s.n, s.skipped = tag, browser, {'width': w, 'height': h}, {}, [0, 0], []
        s.ctx = s.pg = None
    def fresh(s, hash_, store=None):
        if s.ctx: s.ctx.close()
        s.ctx = s.b.new_context(viewport=s.size, reduced_motion='reduce'); s.pg = pg = s.ctx.new_page(); pg.set_default_timeout(15000); pg.on('dialog', lambda d: d.dismiss())
        s.errors = []; pg.on('pageerror', lambda e: s.errors.append(str(e)))
        pg.add_init_script("if(!localStorage.getItem('atlas.theme'))localStorage.setItem('atlas.theme','%s')" % THEME)
        if store: pg.add_init_script("if(!sessionStorage.q){sessionStorage.q=1;for(const [k,v] of Object.entries(%s))localStorage.setItem(k,v)}" % store)
        pg.goto(URL + '#' + hash_, timeout=60000); pg.wait_for_function("()=>document.querySelector('#root')?.childElementCount>0", timeout=60000); pg.wait_for_timeout(600)
        return pg
    def audit(s, name):
        s.n[0] += 1; new = 0
        for hover in (False, True):
            r = s.pg.evaluate(AUDIT, hover); s.n[1] += r['count']
            for x in r['out']:
                k = '|'.join(map(str, (x['sel'], x['fg'], x['bg'], x['hover'], x['off'])))
                if k not in s.found: s.found[k] = {**x, 'where': f'{s.tag}: {name}'}; new += 1
        if new and SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); s.pg.screenshot(path=str(SHOTS / (f'{s.tag}-{name}'.replace('/', '_').replace(' ', '-')[:90] + '.png')))
    def deep(s, name):
        """This state, then every folded section open, and scrolled to the end."""
        pg = s.pg; pg.wait_for_timeout(350); s.audit(name)
        if pg.evaluate("()=>{const d=[...document.querySelectorAll('details:not([open])')];d.forEach(e=>e.open=true);return d.length}"): pg.wait_for_timeout(120); s.audit(name + ' unfolded')
        for i in range(1, 9):
            if not pg.evaluate("""i=>{let m=false;for(const e of document.querySelectorAll('*'))if(e.scrollHeight>e.clientHeight+30&&e.clientHeight>120&&/auto|scroll/.test(getComputedStyle(e).overflowY)){const y=e.scrollTop;e.scrollTop=i*e.clientHeight*.9;if(e.scrollTop!==y)m=true;}const y=scrollY;scrollTo(0,i*innerHeight*.9);return m||scrollY!==y}""", i): break
            pg.wait_for_timeout(60); s.audit(name + ' scrolled')
        pg.evaluate("()=>{scrollTo(0,0);for(const e of document.querySelectorAll('*'))if(e.scrollTop)e.scrollTop=0}")
    def tabs(s, name, within=''):
        q = (within + ' [role=tab]:visible').strip()
        for i in range(min(s.pg.locator(q).count(), 24)):
            try: t = s.pg.locator(q).nth(i); lab = (t.inner_text() or t.get_attribute('aria-label') or str(i)).strip()[:24].replace('\n', ' '); t.click(timeout=1500)
            except Exception: continue
            s.deep(f'{name} › {lab}')
    # ---- builder menus
    def top(s, t):
        g = s.pg.locator('.menu-burger')   # phones fold the menus behind one button
        if g.is_visible() and g.get_attribute('aria-expanded') == 'false': g.click(); s.pg.wait_for_timeout(200)
        s.pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name=t, exact=True).click(); s.pg.wait_for_timeout(150)
    def items(s): return s.pg.locator('.menu-list').last.locator(':scope > li > button')
    def load(s, lab):
        s.top('Labs'); s.pg.locator('.menu-list').last.get_by_role('menuitem', name='Load lab', exact=True).click(); s.pg.wait_for_timeout(200); s.pg.locator('.menu-list').last.get_by_role('menuitem', name=lab, exact=True).click(); s.pg.wait_for_timeout(900)
    def store(s): return s.pg.evaluate("()=>JSON.stringify({...localStorage})")
    def spot(s, name):
        """A point on the device that is not a port or covered by a panel."""
        s.pg.wait_for_function("()=>!document.querySelector('.builder-diagram.cam-live')", timeout=8000)
        for _ in range(15):
          p = s.pg.evaluate("""n=>{const g=document.querySelector(`[aria-label="Select ${n}"]`);if(!g)return null;const r=g.getBoundingClientRect();for(let y=r.top+3;y<r.bottom;y+=2)for(let x=r.left+3;x<r.right;x+=2){const e=document.elementFromPoint(x,y);if(e&&g.contains(e)&&!e.closest('[data-port]'))return[x,y];}return null}""", name)
          if p: break
          s.pg.wait_for_timeout(400)
        return p
    def pick(s, name, button='left'): 
        for x in s.pg.locator('.welcome-back button[aria-label^="Close"], .welcome-back button[aria-label^="Hide"], .welcome-back header button').all()[:1]: x.click()   # shown when the saved lab is a few minutes old; it covers the map
        p = s.spot(name)
        if p: s.pg.mouse.click(*p, button=button)
        else:   # zoomed out, ports can cover a whole switch: address the device itself
            g = s.pg.locator(f'[aria-label="Select {name}"]').first; r = g.bounding_box(); g.dispatch_event('contextmenu' if button == 'right' else 'click', {'clientX': r['x'] + 5, 'clientY': r['y'] + 5, 'bubbles': True})
        s.pg.wait_for_function("n=>[...document.querySelectorAll('.context-menu,.dock-inspector,[aria-pressed=true]')].some(e=>(e.textContent+(e.getAttribute('aria-label')??'')).includes(n))", arg=name, timeout=8000); s.pg.wait_for_timeout(350)

    def run(s, job, boards):
        kind, a = job[0], job[1:]; campus = boards[0]
        if kind == 'screen': s.fresh(a[0], a[1] and boards[a[2]]); n = f'screen {a[0]}' + (f' with {a[1]}' if a[1] else ''); s.deep(n); s.tabs(n, '.learn-host-wrap' if a[0].startswith('network/') and s.pg.locator('.learn-host-wrap [role=tab]').count() else '')
        elif kind == 'menu':
            t, i = a; s.fresh('network', campus)
            if s.tag == 'desktop': s.pick('core-1')
            s.top(t)
            if i < 0: s.audit(f'menu {t}'); return
            if i >= s.items().count(): return   # a phone has fewer entries
            it = s.items().nth(i); label = it.inner_text().split('\n')[0].strip(); n = f'menu {t} › {label}'
            if it.is_disabled() or label.startswith(SKIP): return
            it.click(); s.pg.wait_for_timeout(300)
            if s.pg.locator('.menu-list').count() > 1:
                s.audit(n); subs = s.items().count()
                if t in ('File', 'Insert') or label in ('Load lab', 'Build a real place', 'Colour cables by', '3D cables', 'Workspace', 'Device', 'Cable'): return
                for j in range(min(subs, 12)):
                    s.fresh('network', campus)
                    s.pick('core-1'); s.top(t); s.items().nth(i).click(); s.pg.wait_for_timeout(200); it = s.items().nth(j)
                    if it.is_disabled(): continue
                    m = it.inner_text().split('\n')[0]; it.click(); s.audit(f'{n} › {m}') if s.pg.locator('.menu-list').count() > 2 else s.deep(f'{n} › {m}')
                return
            s.deep(n); s.tabs(n)
        elif kind == 'traffic':
            s.fresh('network', campus); s.top('Analyze'); s.pg.locator('.menu-list').last.get_by_role('menuitem', name='Traffic generator').or_(s.pg.locator('.menu-list button', has_text='Traffic generator')).first.click()
            for v in s.pg.get_by_label('Flow application').locator('option').evaluate_all('o=>o.map(x=>x.value)'):
                s.pg.get_by_label('Flow application').select_option(v); s.pg.get_by_label('Flow destination').select_option(index=1); s.pg.get_by_role('button', name='Add flow', exact=True).click()
            assert s.pg.locator('.tg-app').count() >= 5, 'every kind of traffic is listed'
            s.deep('traffic flows'); s.pg.get_by_role('button', name='Start', exact=True).click(); s.pg.wait_for_timeout(900); s.deep('traffic running')
        elif kind == 'press':   # every button of a screen, once each: what does it open, and can it be read?
            screen, b, step, of = a; seed = boards[b] if b is not None else None
            q = ('button:not(nav.workspaces *):not(.menu-bar *):not([role=tab]):visible')
            def start():
                s.fresh('network' if screen in ('diagram', 'unifi') else screen, seed)
                if screen == 'network': s.pick('core-1') if s.tag == 'desktop' else None
                if screen == 'diagram': s.pg.locator('.v31-hud select, .workflow-hud select').first.select_option(label='Diagram'); s.pg.wait_for_selector('.dg-host')
                if screen == 'unifi':
                    s.pg.locator('.tray-search').first.fill('UDM'); s.pg.wait_for_timeout(500); s.pg.locator('.palette-tile, .dtray-tile').first.click(); s.pg.wait_for_timeout(900)
                    name = json.loads(s.pg.evaluate("()=>localStorage.getItem('network-atlas-builder-v1')"))['devices'][0]['name']; s.pick(name); s.pg.get_by_role('tab', name='Config', exact=True).first.click(); s.pg.locator('.unifi-wrap button').first.click(); s.pg.wait_for_timeout(500)
                s.pg.wait_for_timeout(300)
            start(); count = min(s.pg.locator(q).count(), 140)
            if step == 0: s.deep(f'{screen} (buttons)')
            for i in range(step, count, of):
                if i != step: start()
                try:
                    x = s.pg.locator(q).nth(i); lab = ((x.get_attribute('aria-label') or '') or x.inner_text(timeout=2000)).strip()[:40].replace('\n', ' ')
                    if x.is_disabled() or lab.startswith(SKIP + ('Download', 'Delete', 'Copy')): continue
                    x.click(timeout=2500)
                except Exception: continue   # covered or gone: a person could not press it either
                s.pg.wait_for_timeout(450); s.audit(f'{screen}: {lab}')
        elif kind == 'bootcamp':
            s.fresh('network'); s.pg.get_by_role('button', name='Learn ▾', exact=True).click(); s.pg.locator('.learn-pop button', has_text='Live Bootcamp').first.click(); s.deep('bootcamp lobby')
            s.pg.locator('.bc-card .bc-btn.primary').nth(a[0]).click(); s.pg.wait_for_selector('.bc-panel'); s.deep(f'bootcamp {a[0]}'); s.tabs(f'bootcamp {a[0]}', '.bc-panel')
            for n in range(1, min(4, s.pg.locator('.bc-step-pill').count())): s.pg.locator('.bc-step-pill').nth(n).click(); s.deep(f'bootcamp {a[0]} module {n + 1}')
        elif kind == 'pdu':
            s.fresh('network', campus); s.top('Simulate'); s.pg.locator('.menu-list button', has_text='Capture protocol').first.click(); s.pg.wait_for_selector('.sim-events td button'); s.pg.wait_for_timeout(500)
            s.pg.locator('.sim-events td button').first.dispatch_event('click'); s.pg.wait_for_selector('.pdu-detail'); s.deep('PDU information'); s.tabs('PDU information', '.pdu-detail')
            for b in s.pg.locator('.pdu-detail .pdu-tabs button').all(): b.click(); s.deep('PDU information ' + b.inner_text())
        elif kind == 'hall':   # a data hall full of cabinets: the floor plan in each mode, every tool and layer, and the 3D hall
            s.fresh('datacenter', campus); s.top('View'); s.pg.locator('.menu-list button', has_text='Data hall floor plan').first.click()
            s.pg.locator('.dc-setup-wrap button', has_text='Build a new hall').or_(s.pg.locator('.dc-setup-wrap button', has_text='Build data center')).first.evaluate('e=>e.click()'); s.pg.wait_for_selector('.dc-cab'); s.pg.wait_for_timeout(900); s.deep('hall floor')
            more = s.pg.locator('.dc-more:visible')
            if more.count(): more.first.click(); s.pg.wait_for_timeout(300); s.audit('hall floor, all tools')
            s.pg.locator('.dc-legend button, .dc-legend summary').first.evaluate('e=>e.click()'); s.pg.wait_for_timeout(300)
            on = s.pg.evaluate("()=>{const b=[...document.querySelectorAll('.dc-floor-host input[type=checkbox]')];b.forEach(e=>{if(!e.checked)e.click()});return b.length}"); assert on >= 5, f'layers: {on}'
            s.pg.wait_for_timeout(500); s.audit('hall floor, every layer on')
            q = '.dc-floor-host button:not(.atlas-cscroll *):visible'
            for lab in dict.fromkeys(s.pg.locator(q).evaluate_all("e=>e.map(x=>(x.getAttribute('aria-label')||x.innerText).trim())")):
                if not lab or lab.startswith(SKIP) or lab in ('2D', '3D'): continue
                try: s.pg.locator(q).filter(has_text=lab.split('\n')[0]).first.click(timeout=1500)
                except Exception: continue
                s.pg.wait_for_timeout(350); s.audit('hall floor: ' + lab[:30].replace('\n', ' '))
            for m in ('Design', 'Monitor'):
                s.pg.locator('.dc-seg button', has_text=m).first.evaluate('e=>e.click()'); s.pg.wait_for_timeout(700); s.deep('hall ' + m)
            s.pg.locator('.dc-seg button', has_text='3D').first.evaluate('e=>e.click()'); s.pg.wait_for_timeout(2500); s.deep('hall 3D')
        elif kind == 'bell': s.fresh('network', campus); s.pg.locator('.bell').first.click(); s.deep('notifications')
        elif kind == 'world-site':
            pg = s.fresh('world', boards[2]); site = json.loads(json.loads(boards[2])['network-atlas-builder-v1'])['sites']; sid = next(x['id'] for x in site if x['name'] == a[0])
            for n in range(pg.locator('.wv-site-label').count()): pg.locator('.wv-site-label').nth(n).dispatch_event('pointerdown', {'bubbles': True, 'button': 0}); pg.wait_for_timeout(300); s.audit(f'world 2D site {n}')
            pg.get_by_role('button', name='3D city', exact=True).click(); pg.wait_for_selector('canvas.w3d-canvas', timeout=30000); pg.wait_for_timeout(1500); s.audit('world 3D city')
            pg.evaluate('i=>window.__atlasTour.focusBuilding(i)', sid); pg.wait_for_timeout(1800); s.deep(f'world 3D {a[0]}')
            c = pg.locator('canvas.w3d-canvas').bounding_box(); pg.mouse.move(c['x'] + c['width'] / 2, c['y'] + c['height'] / 2)
            for z in range(14):   # keep zooming in: cutaway, then inside
                pg.mouse.wheel(0, -260); pg.wait_for_timeout(900); s.audit(f'world 3D {a[0]}, zoom {z}')
                if (pg.evaluate('()=>window.__worldZoom') or {}).get('level') == 'building': break
            pg.wait_for_timeout(1500); s.deep(f'world 3D inside {a[0]}')
        elif kind == 'learn-menu':
            s.fresh('network', campus); s.pg.get_by_role('button', name='Learn ▾', exact=True).click(); s.pg.wait_for_timeout(200); s.audit('Learn ▾')
            for x in ('Procedures library', 'Real-world builds'):
                s.fresh('network', campus); s.pg.get_by_role('button', name='Learn ▾', exact=True).click(); s.pg.locator('.learn-pop button', has_text=x).first.click(); s.deep('Learn ▾ › ' + x)
        elif kind == 'device':
            s.fresh('network', boards[a[1]]); s.pick(a[0]); s.deep('device ' + a[0])
            b = s.pg.get_by_role('button', name='Show tools', exact=True).or_(s.pg.locator('.hud-stepper button').first)
            if b.count(): b.click(); s.deep(f'device {a[0]}, tools shown')
            s.tabs(f'device {a[0]}')
        elif kind == 'context':
            s.fresh('network', campus); s.pick('core-1', 'right'); s.audit('right-click core-1')
            for i in range(s.items().count() if s.pg.locator('.menu-list').count() else s.pg.locator('.context-menu button').count()):
                try:
                    s.fresh('network', campus); s.pick('core-1', 'right'); b = s.pg.locator('.context-menu button:visible').nth(i); m = b.inner_text().split('\n')[0]
                    if b.is_disabled() or m.startswith('Delete'): continue
                    b.click(); s.deep('right-click core-1 › ' + m)
                except Exception as e: s.skipped.append(f'right-click {i}: ' + str(e).split('\n')[0][:80])
        elif kind == 'lesson':
            s.fresh('network/path'); s.pg.evaluate("()=>document.querySelectorAll('.lpath-stages details').forEach(d=>d.open=true)"); s.pg.locator('.lpath-stages ul button', has_text=a[0]).first.click(); s.pg.wait_for_timeout(600); s.deep('lesson ' + a[0]); s.tabs('lesson ' + a[0], '.guide-panel2')
        elif kind == 'exam':
            s.fresh('exams'); pg = s.pg; pg.locator('.exam-track-card', has_text=a[0]).first.click(); pg.locator('.exam-start-btn').click(); pg.wait_for_timeout(300)
            for q in range(6):
                s.deep(f'exam {a[0]} question')
                if pg.locator('.exam-choice').count():
                    for k in range(2 if 'Choose' in pg.locator('.exam-badge').first.inner_text() else 1): pg.locator('.exam-choice').nth(k).click()
                    pg.get_by_role('button', name='Check answer', exact=True).click()
                else: pg.get_by_role('button', name='I don’t know — show me the answer').click()
                s.deep(f'exam {a[0]} answer'); pg.get_by_role('button', name='Next question ▸').click()
            pg.get_by_role('button', name='Finish & Score', exact=True).click(); s.deep(f'exam {a[0]} report')

def work(arg):
    job, tag, w, h, boards = arg; name = f'{tag} {" ".join(map(str, job))}'
    with sync_playwright() as p:
        b = launch(p); c = Crawl(b, tag, w, h); err = ''
        for _ in range(3):   # a busy machine can be slow to draw the page; a real problem fails every time
            try: c.run(job, boards); err = ''; break
            except Exception as e:
                err = str(e).split('\n')[0][:140]
                if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); c.pg.screenshot(path=str(SHOTS / ('stuck-' + name.replace('/', '_').replace(' ', '-') + '.png')))
        b.close()
    return name, c.found, c.n, c.skipped + ([err] if err else []), getattr(c, 'errors', [])

def main():
    t0 = time.time(); sizes = [s for s in (('desktop', 1440, 900), ('phone', 390, 844)) if os.environ.get('ATLAS_READ', s[0]) == s[0]]
    with sync_playwright() as p:
        b = launch(p); c = Crawl(b, 'desktop', 1440, 900); boards = []; menus = []
        for lab, dev in ((CAMPUS, 'core-1'), (POD, 'rsw001.p001.f01.lab1')):   # wait for the autosave, or every later page opens an empty map
            c.fresh('network'); c.load(lab); c.pg.wait_for_function("d=>(localStorage.getItem('network-atlas-builder-v1')??'').includes(d)", arg=dev, timeout=30000); boards.append(c.store())
        made = subprocess.run(['node', '--experimental-strip-types', str(Path(__file__).with_name('world-sites-board.ts'))], capture_output=True, text=True, check=True).stdout
        boards.append(json.dumps({'network-atlas-builder-v1': made})); c.fresh('network', boards[0]); tops = c.pg.locator('[role=menubar] > .menu-top > [role=menuitem]').all_inner_texts()
        for t in tops:
            c.top(t); k = c.items().count(); c.pg.keyboard.press('Escape'); menus += [('menu', t, i) for i in range(-1, k)]
        b.close()
    jobs = []
    for tag, w, h in sizes:
        js = [('screen', x, '', 0) for x in SCREENS] + [('screen', 'datacenter', 'a pod', 1), ('screen', 'world', 'a campus', 0), ('screen', 'studio/design', 'a campus', 0)]
        js += [('lesson', x) for x in ('What is a network?', 'VLANs and access ports')] + [('exam', x) for x in ('CCNA 200-301', 'ACE-A')]
        js += menus + [('traffic',), ('bell',), ('hall',), ('pdu',), ('bootcamp', 0), ('bootcamp', 2), ('world-site', 'DC-East'), ('world-site', 'Smith House')]
        for x, b in (('network', 0), ('diagram', 0), ('datacenter', 1), ('world', 2), ('plans', None), ('studio/plan', 0), ('studio/design', 0), ('studio/materials', 0), ('studio/build', 0), ('studio/execute', 0), ('studio/handover', 0), ('exams', None), ('exercises', None),
                     ('arcade', None), ('optics', None), ('visuals', None), ('career', None), ('network/path', None), ('network/protolab', None), ('network/academy', None), ('network/handbook', None), ('network/drills', None), ('network/coach', None), ('network/ccna', None)) + ((('unifi', None),) if tag == 'desktop' else ()):
            js += [('press', x, b, k, 5) for k in range(5)]
        if tag == 'desktop': js += [('learn-menu',), ('context',)] + [('device', d, 0) for d in ('core-1', 'access-1', 'ap-1f-01', 'pc-1f-01', 'phone-1f-01')] + [('device', 'rsw001.p001.f01.lab1', 1), ('device', 'node101.p001.lab1', 1)]
        jobs += [(j, tag, w, h, boards) for j in js if ONLY.lower() in f'{tag} {" ".join(map(str, j))}'.lower()]
    found, n, trouble = {}, [0, 0], []
    with ProcessPoolExecutor(int(os.environ.get('ATLAS_JOBS', 10))) as ex:
        for name, fnd, k, skipped, errors in ex.map(work, jobs):
            for key, x in fnd.items(): found.setdefault(key, x)
            n[0] += k[0]; n[1] += k[1]; trouble += [f'{name}: {x}' for x in skipped] + [f'{name}: page error {x[:100]}' for x in errors]
    rows = sorted(found.values(), key=lambda x: x['ratio'])
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); (SHOTS / 'findings.json').write_text(json.dumps(rows, indent=1, ensure_ascii=False))
    for x in trouble: print('  not checked:', x)
    for x in rows[:150]: print(f"{x['ratio']:5} (needs {x['need']}) {'hover ' if x['hover'] else ''}{'off ' if x['off'] else ''}{'~ ' if x['soft'] else ''}{x['size']:g}px {x['fg']} on {x['bg']} | {x['text']!r} | {x['sel']} | {x['where']}")
    print(f'{len(jobs)} jobs, {n[0]} states, {n[1]} texts, {time.time()-t0:.0f}s:', f'{len(rows)} kinds of text are hard to read' if rows else 'INCOMPLETE: no hard-to-read text in what was opened' if trouble else 'all text is readable')
    sys.exit(1 if rows or trouble or not n[0] else 0)

if __name__ == '__main__': main()
