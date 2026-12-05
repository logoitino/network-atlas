from pathlib import Path
import re
root=Path(__file__).resolve().parent.parent
out=root/'dist'
page=(out/'index.html').read_text()
script=re.compile(r'<script type="module"[^>]*?src="([^"]+)"[^>]*></script>')
style=re.compile(r'<link rel="stylesheet"[^>]*?href="([^"]+)"[^>]*>')
def bundle(pattern,wrap):
 global page
 m=pattern.search(page)
 if not m: raise RuntimeError('Expected one bundled asset')
 asset=out/m[1].removeprefix('./').lstrip('/')
 data=asset.read_text()
 if '</script' in data.lower() or '</style' in data.lower(): raise RuntimeError('Inline asset has an HTML closing tag')
 page=page[:m.start()]+wrap(data)+page[m.end():]
bundle(script,lambda v:'<script type="module">\n'+v+'\n</script>')
bundle(style,lambda v:'<style>\n'+v+'\n</style>')
notices='\n\n'.join(f'{name}\n'+(root/'node_modules'/name/'LICENSE').read_text() for name in ['react','react-dom','three','scheduler'])
(out/'THIRD-PARTY-NOTICES.txt').write_text(notices)
page=page.replace('</body>', '<!-- Third-party licenses\n'+notices.replace('--','—')+'\n-->\n</body>')
(root/'network-atlas-uplink-pilot.html').write_text(page)
