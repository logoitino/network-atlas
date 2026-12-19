"""Construction logistics: quantities remain recorded separately from planned demand and export with the work register."""
import csv, io, zipfile
from playwright.sync_api import sync_playwright,expect
from _legacy import launch,URL

with sync_playwright() as p:
    b=launch(p);page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce',accept_downloads=True)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(URL+'#studio/materials')
    st=page.get_by_role('main',name='Project Studio')
    def step(name):st.locator('.st-steps .st-step').filter(has_text=name).click()
    mat=st.get_by_role('region',name='Materials receiving');expect(mat).to_be_visible()
    row=mat.locator('.st-logistics-material').first
    ordered=row.get_by_role('textbox',name='Ordered quantity',exact=False)
    received=row.get_by_role('textbox',name='Received quantity',exact=False)
    ordered.fill('10');ordered.press('Enter')
    ordered.fill('');ordered.press_sequentially('-');ordered.press('Tab');expect(ordered).to_have_value('10')
    ordered.fill('99');ordered.press('Escape');expect(ordered).to_have_value('10')
    received.fill('0');received.press('Enter')
    expect(row.get_by_text('Short',exact=True)).to_be_visible()
    mat.get_by_role('button',name='Go to Build register').click()
    reg=st.get_by_role('region',name='Construction work & risks');reg.get_by_role('button',name='Add entry').click()
    reg.get_by_label('Title').fill('Deliver cable to staging')
    reg.get_by_role('combobox',name='Type',exact=False).select_option('risk')
    reg.get_by_role('combobox',name='Status',exact=False).select_option('blocked')
    reg.get_by_label('Owner / crew').fill('Install crew')
    reg.get_by_label('Delivery / staging location').fill('Receiving door A')
    reg.get_by_label('Needed by').fill('2027-01-12')
    reg.get_by_label('Blockers').fill('=Needs lift confirmation')
    step('Handover')
    st.get_by_role('button',name='Show copyable handoff').click()
    copy=st.get_by_label('Copyable construction handoff').input_value()
    assert 'Install crew' in copy and 'Receiving door A' in copy and '2027-01-12' in copy
    with page.expect_download() as file:st.get_by_role('button',name='Export project pack (.zip)',exact=True).click()
    with zipfile.ZipFile(file.value.path()) as z:
        def rows(name):return list(csv.DictReader(io.StringIO(z.read(f'project/logistics/{name}.csv').decode('utf-8-sig'))))
        ds=rows('receiving');assert ds[0]['Ordered']=='10' and ds[0]['Received']=='0' and ds[0]['Status']=='Short',ds[0]
        w=rows('work-register');assert len(w)==1 and w[0]['Status']=='Blocked' and w[0]['Blockers'].startswith("'="),w
    st.get_by_role('button',name='Logistics backup',exact=True).click()
    saved=st.get_by_label('Logistics backup text').input_value()
    st.get_by_role('button',name='Restore logistics backup',exact=True).click()
    st.get_by_label('Paste logistics backup').fill(saved.replace('Install crew','Install crew B'))
    st.get_by_role('button',name='Restore saved logistics').click()
    step('Build');expect(reg.get_by_role('button',name='Install crew B',exact=False)).to_be_visible()
    step('Materials');expect(row.get_by_role('textbox',name='Received quantity',exact=False)).to_have_value('0')
    page.reload();expect(row.get_by_role('textbox',name='Ordered quantity',exact=False)).to_have_value('10')
    page.set_viewport_size({'width':390,'height':844});step('Build');expect(reg.get_by_role('button',name='Deliver cable to staging',exact=False)).to_be_visible()
    assert not errors,errors
    b.close()
print('Construction logistics receiving, crew and risks persisted and exported')
