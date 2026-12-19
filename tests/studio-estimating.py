"""Project Studio v63: Cost estimating, product links, custom products/exact costs, bulk receiving, and PDF/CSV/TSV/ZIP exports across desktop, 390px phone, and sandboxed viewer."""
import csv, io, os, zipfile
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, URL

with sync_playwright() as p:
    b = launch(p)
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce', accept_downloads=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL + '#studio/materials')

    st = page.get_by_role('main', name='Project Studio')
    expect(st).to_be_visible()
    est = st.get_by_role('region', name='Cost estimating & product sourcing')
    expect(est).to_be_visible()

    grand = est.get_by_test_id('estimate-grand-total')
    initial_total = grand.inner_text()
    assert initial_total.startswith('$') and initial_total != '$0.00', f'expected reference total, got {initial_total}'

    # 1. Override exact unit cost + attach clickable product link on first planned line
    first_row = est.locator('.st-est-row').first
    cost_in = first_row.get_by_role('textbox', name='Exact unit cost ($)', exact=False)
    cost_in.fill('4150.50')
    cost_in.press('Enter')
    expect(first_row.get_by_text('Exact cost')).to_be_visible()

    first_row.get_by_role('button', name='Product link & details', exact=False).click()
    vendor_in = first_row.get_by_role('textbox', name='Vendor for', exact=False)
    vendor_in.press_sequentially('Graybar Electric')
    expect(vendor_in).to_have_value('Graybar Electric')
    url_in = first_row.get_by_role('textbox', name='Product URL', exact=False)
    url_in.fill('https://www.cisco.com/site/us/en/products/networking/switches/index.html')
    url_in.press('Enter')
    link_el = first_row.get_by_role('link', name='cisco.com ↗')
    expect(link_el).to_be_visible()
    assert link_el.get_attribute('href') == 'https://www.cisco.com/site/us/en/products/networking/switches/index.html'

    # 2. Add a custom product with exact cost, vendor, SKU, and clickable URL
    est.get_by_role('button', name='+ Add product / cost line').click()
    add_reg = est.get_by_role('region', name='Add custom product or cost line')
    add_reg.get_by_label('Custom product name').fill('Ubiquiti USW-Pro-Max-24-PoE')
    add_reg.get_by_label('Custom product quantity').fill('2')
    add_reg.get_by_label('Custom product unit', exact=True).fill('ea')
    add_reg.get_by_label('Custom product unit cost').fill('799.00')
    add_reg.get_by_label('Custom product vendor').fill('B&H Photo')
    add_reg.get_by_label('Custom product SKU').fill('USW-PRO-MAX-24-POE')
    add_reg.get_by_label('Custom product URL').fill('https://store.ui.com/us/en/products/usw-pro-max-24-poe')
    add_reg.get_by_label('Custom product lead time').fill('14')
    add_reg.get_by_role('button', name='Save product line').click()

    custom_row = est.locator('.st-est-row').filter(has_text='Ubiquiti USW-Pro-Max-24-PoE')
    expect(custom_row).to_be_visible()
    expect(custom_row).to_contain_text('$1,598.00')
    expect(custom_row.get_by_role('link', name='store.ui.com ↗')).to_be_visible()

    # 3. Verify custom product also appears in Materials receiving & test bulk Order / Receive
    mat = st.get_by_role('region', name='Materials receiving')
    recv_custom = mat.locator('.st-logistics-material').filter(has_text='Ubiquiti USW-Pro-Max-24-PoE')
    expect(recv_custom).to_be_visible()
    mat.get_by_role('button', name='Order all planned').click()
    expect(recv_custom.get_by_role('textbox', name='Ordered quantity', exact=False)).to_have_value('2')

    # 4. Adjust tax & markup in Estimating controls
    est.locator('details.st-est-controls summary').click()
    est.get_by_label('Sales tax percent').fill('8')
    est.get_by_label('Client markup percent').fill('10')

    # 5. Download & verify real PDF (.pdf) with clickable product URI annotations
    with page.expect_download() as pdf_dl:
        est.get_by_role('button', name='Export PDF (.pdf)').click()
    assert pdf_dl.value.suggested_filename.endswith('-estimate-logistics.pdf')
    pdf_raw = open(pdf_dl.value.path(), 'rb').read().decode('latin1')
    assert pdf_raw.startswith('%PDF-1.4\n') and '%%EOF' in pdf_raw
    assert '/Subtype /Link' in pdf_raw
    assert 'https://store.ui.com/us/en/products/usw-pro-max-24-poe' in pdf_raw
    assert 'Ubiquiti USW-Pro-Max-24-PoE' in pdf_raw

    # 6. Download & verify Estimate CSV (.csv)
    with page.expect_download() as csv_dl:
        est.get_by_role('button', name='Export Estimate CSV (.csv)').click()
    assert csv_dl.value.suggested_filename.endswith('-estimate-logistics.csv')
    csv_text = open(csv_dl.value.path(), 'rb').read().decode('utf-8-sig')
    parsed = list(csv.reader(io.StringIO(csv_text)))
    assert any('Ubiquiti USW-Pro-Max-24-PoE' in r and 'https://store.ui.com/us/en/products/usw-pro-max-24-poe' in r for r in parsed)
    assert any('GRAND TOTAL' in r for r in parsed)

    # 7. Handover .zip bundles estimate.csv + estimate-report.pdf alongside receiving.csv & work-register.csv
    st.locator('.st-steps .st-step').filter(has_text='Handover').click()
    with page.expect_download() as zip_dl:
        st.get_by_role('button', name='Export project pack (.zip)', exact=True).click()
    with zipfile.ZipFile(zip_dl.value.path()) as zf:
        names = set(zf.namelist())
        for req_file in ('project/logistics/receiving.csv', 'project/logistics/work-register.csv', 'project/logistics/estimate.csv', 'project/logistics/estimate-report.pdf'):
            assert req_file in names, f'missing {req_file} in {names}'
        assert zf.read('project/logistics/estimate-report.pdf').startswith(b'%PDF-1.4\n')

    # 8. Mobile 390x844 layout check — zero horizontal overflow
    page.set_viewport_size({'width': 390, 'height': 844})
    st.locator('.st-steps .st-step').filter(has_text='Materials').click()
    page.wait_for_timeout(200)
    overflow = page.evaluate("""() => {
        const el = document.querySelector('main.studio .st-body');
        return el ? el.scrollWidth - el.clientWidth : 0;
    }""")
    assert overflow <= 2, f'unexpected horizontal overflow on 390px phone: {overflow}px'

    # 9. Restricted sandboxed iframe check — Copy table for Sheets / Excel falls back cleanly
    sb_page = b.new_page(viewport={'width': 1280, 'height': 800})
    sb_errs = []
    sb_page.on('pageerror', lambda e: sb_errs.append(str(e)))
    html_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'network-atlas-uplink-pilot.html')
    assert os.path.exists(html_path), f'offline HTML bundle missing at {html_path}'
    raw_html = open(html_path, 'r', encoding='utf-8').read()
    # Boot directly at #studio/materials inside sandbox="allow-scripts" (no allow-same-origin -> no localStorage/clipboard)
    injected = raw_html.replace('<head>', '<head><script>try{location.hash="#studio/materials"}catch(e){}</script>', 1)
    sb_page.set_content('<!doctype html><iframe id="sb" sandbox="allow-scripts" style="width:1200px;height:760px;border:0"></iframe>')
    sb_page.evaluate('(src) => { document.getElementById("sb").srcdoc = src; }', injected)
    fl = sb_page.frame_locator('#sb')
    fl.get_by_role('button', name='Project Studio').click()
    fl.locator('.st-steps .st-step').filter(has_text='Materials').click()
    # Verify custom-product Save works inside sandbox="allow-scripts" (without allow-forms) via click and Enter
    fl.get_by_role('button', name='+ Add product / cost line').click()
    sb_add = fl.get_by_role('region', name='Add custom product or cost line')
    sb_add.get_by_label('Custom product name').fill('Sandbox Fiber Jumper')
    sb_add.get_by_label('Custom product unit cost').fill('19.50')
    sb_add.get_by_label('Custom product unit cost').press('Enter')
    expect(fl.locator('.st-est-row').filter(has_text='Sandbox Fiber Jumper')).to_be_visible()
    fl.get_by_role('button', name='Copy table for Sheets / Excel').click()
    expect(fl.get_by_label('Tab-separated estimate table')).to_be_visible()
    assert not sb_errs, sb_errs

    assert not errors, errors
    b.close()
print('Studio estimating, product links, custom costs, and PDF/CSV/TSV/ZIP exports passed across desktop, phone & sandbox')
