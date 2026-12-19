import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultRequirements,studio} from '../src/ui/studio/studioData.ts';
import {
 addCustomItem,
 updateCustomItem,
 removeCustomItem,
 setMaterialSpec,
 updateEstimateSettings,
 normalizeProductUrl,
 parseMoneyInput,
 estimateRows,
 estimateSummary,
 estimateCsv,
 estimateTsv,
 buildEstimatePdf,
 referenceUnitCost,
} from '../src/ui/studio/estimating.ts';
import {
 addWorkEntry,
 logisticsFiles,
 logisticsSummary,
 markAllOrderedAsPlanned,
 receivingRows,
 setReceivingQuantity,
 updateWorkEntry,
 type LogisticsMaterial,
 type LogisticsPlan,
} from '../src/ui/studio/logistics.ts';
import {logisticsBackup,restoreLogisticsBackup} from '../src/ui/studio/constructionBackup.ts';

const sampleMats:LogisticsMaterial[]=[
 {item:'C9300-48P (Access switch)',qty:2,unit:'ea',category:'active'},
 {item:'Cat6A horizontal cable (305 m box)',qty:4,unit:'box',category:'cabling'},
 {item:'10G SFP+ SR optic',qty:4,unit:'ea',category:'optics'},
];

test('product URLs allow only http/https and reject dangerous schemes or malformed links',()=>{
 assert.equal(normalizeProductUrl(''), '');
 assert.equal(normalizeProductUrl('  https://www.fs.com/products/11552.html  '),'https://www.fs.com/products/11552.html');
 assert.equal(normalizeProductUrl('http://intranet.corp.example/sku/123'),'http://intranet.corp.example/sku/123');
 for(const bad of ['javascript:alert(1)','data:text/html,<h1>x</h1>','vbscript:msgbox','file:///etc/passwd','ftp://files.example.com/a','not a url','https://'])
  assert.equal(normalizeProductUrl(bad),undefined,`should reject ${bad}`);
});

test('money parser accepts plain decimals and currency symbols while rejecting negative or non-finite values',()=>{
 assert.equal(parseMoneyInput(''),null);
 assert.equal(parseMoneyInput('  $1,249.50 '),1249.5);
 assert.equal(parseMoneyInput('0'),0);
 assert.equal(parseMoneyInput('49.99'),49.99);
 for(const bad of ['-$5','-1','NaN','Infinity','12.345','abc'])
  assert.equal(parseMoneyInput(bad),undefined,`should reject ${bad}`);
});

test('estimating combines exact user costs, reference defaults, custom products with links, waste %, labor, tax, shipping, contingency & markup',()=>{
 assert.ok(referenceUnitCost(sampleMats[0])>0,'catalog reference cost exists for C9300-48P');
 let plan:LogisticsPlan|undefined;
 // Override exact cost + vendor + product link + lead time on C9300-48P
 plan=setMaterialSpec(plan,sampleMats[0],{
  unitCost:4200,
  vendor:'CDW',
  sku:'C9300-48P-A',
  productUrl:'https://www.cisco.com/c/en/us/products/switches/catalyst-9300-series-switches/index.html',
  leadTimeDays:21,
  poNumber:'PO-8841',
 });
 // Override exact cost on Cat6A box and SFP+ optic so math is 100% deterministic
 plan=setMaterialSpec(plan,sampleMats[1],{unitCost:250,vendor:'Graybar',sku:'CAT6A-CMP-BLU'});
 plan=setMaterialSpec(plan,sampleMats[2],{unitCost:45,vendor:'FS.com',sku:'SFP-10GSR-85',productUrl:'https://www.fs.com/products/11552.html',leadTimeDays:5});

 // Add a custom logistics product (scissor lift rental / specialty item) with exact cost and link
 plan=addCustomItem(plan,{
  item:'19-ft Scissor Lift Rental',
  category:'tools',
  qty:1,
  unit:'wk',
  unitCost:650,
  vendor:'Sunbelt',
  sku:'LIFT-19E',
  productUrl:'https://www.sunbeltrentals.com/',
  leadTimeDays:3,
 });
 assert.equal(plan.customItems?.length,1);

 // Configure estimating parameters: 10% cabling waste, 20h labor @ $125/h, $300 shipping, 8% tax on materials, 10% contingency, 15% client markup
 plan=updateEstimateSettings(plan,{
  wastePct:10,
  laborHours:20,
  laborRate:125,
  shippingFlat:300,
  taxPct:8,
  contingencyPct:10,
  markupPct:15,
  useReferenceCosts:false,
 });

 const rows=estimateRows(plan,sampleMats);
 assert.equal(rows.length,4);
 // C9300-48P: active (waste applies to cabling, not active switches) -> qty 2 * $4200 = $8400
 const swRow=rows.find(r=>r.item.startsWith('C9300'))!;
 assert.equal(swRow.billableQty,2);
 assert.equal(swRow.costSource,'exact');
 assert.equal(swRow.extendedCost,8400);
 assert.equal(swRow.productUrl,'https://www.cisco.com/c/en/us/products/switches/catalyst-9300-series-switches/index.html');

 // Cat6A box: cabling gets +10% waste rounded up to whole boxes (4 * 1.1 = 4.4 -> 5 boxes) * $250 = $1250
 const cabRow=rows.find(r=>r.category==='cabling')!;
 assert.equal(cabRow.billableQty,5);
 assert.equal(cabRow.extendedCost,1250);

 // Optics: 4 * $45 = $180; Lift: 1 * $650 = $650 -> Materials subtotal = 8400 + 1250 + 180 + 650 = $10,480.00
 const sum=estimateSummary(plan,sampleMats,{users:40,wiredDrops:30,deadline:'2026-12-25',today:'2026-12-19'});
 assert.equal(sum.materialsSubtotal,10480);
 assert.equal(sum.laborHours,20);
 assert.equal(sum.laborSubtotal,2500);
 assert.equal(sum.shippingTotal,300);
 // Tax = 8% of $10,480 = $838.40
 assert.equal(sum.taxTotal,838.4);
 // Pre-contingency = 10480 + 2500 + 300 + 838.40 = 14118.40; Contingency 10% = $1,411.84; Subtotal = $15,530.24
 assert.equal(sum.contingencyTotal,1411.84);
 assert.equal(sum.costSubtotal,15530.24);
 // Markup 15% of 15530.24 = $2,329.54 -> Grand total = $17,859.78
 assert.equal(sum.markupTotal,2329.54);
 assert.equal(sum.grandTotal,17859.78);
 assert.equal(sum.costPerUser,446.49);
 assert.equal(sum.costPerDrop,595.33);
 assert.equal(sum.maxLeadTimeDays,21);
 assert.equal(sum.leadTimeRisk,true,'21-day lead time from 2026-12-19 exceeds 2026-12-25 go-live');
});

test('custom products participate in Materials receiving (Ordered / Received / Short) and backup/restore round-trips losslessly',()=>{
 let plan=addCustomItem(undefined,{
  item:'Corning CCH-01U Fiber Housing',
  category:'rack',
  qty:2,
  unit:'ea',
  unitCost:310.25,
  vendor:'Anixter',
  sku:'CCH-01U',
  productUrl:'https://www.corning.com/',
  leadTimeDays:7,
 });
 const cid=plan.customItems![0].id;
 plan=updateCustomItem(plan,cid,{qty:3});
 // Custom item appears alongside planned materials in receivingRows when merged
 const allRows=receivingRows(plan,sampleMats,{includeCustom:true});
 const cRow=allRows.find(r=>r.item==='Corning CCH-01U Fiber Housing')!;
 assert.ok(cRow,'custom item appears in receiving lines');
 assert.equal(cRow.planned,3);
 plan=setReceivingQuantity(plan,cRow,'ordered',3);
 plan=setReceivingQuantity(plan,cRow,'received',2);
 const afterRecv=receivingRows(plan,sampleMats,{includeCustom:true}).find(r=>r.item==='Corning CCH-01U Fiber Housing')!;
 assert.equal(afterRecv.status,'Short');
 assert.equal(afterRecv.short,1);

 // Work entry with crew hours & equipment cost also round-trips through backup
 plan=addWorkEntry(plan,'work');
 plan=updateWorkEntry(plan,plan.work[0].id,{title:'Core drill MDF sleeve',owner:'Facilities',neededBy:'2027-01-10',hours:6,cost:480});

 const raw=logisticsBackup(plan);
 const restored=restoreLogisticsBackup(raw);
 assert.deepEqual(restored,plan);

 // Reject malicious URL in backup
 assert.throws(()=>restoreLogisticsBackup(raw.replace('https://www.corning.com/','javascript:alert(1)')),/Invalid/);

 // Removing custom item cleans it up
 const afterRm=removeCustomItem(plan,cid);
 assert.equal((afterRm.customItems??[]).length,0);
});

test('CSV, TSV, and dependency-free PDF exports contain itemized products, URLs, totals, formula safety, and clickable PDF URI links',()=>{
 const req=defaultRequirements(),design=studio.design(req),mats=studio.materials(req,design);
 let plan=setMaterialSpec(undefined,mats[0],{
  unitCost:1895.5,
  vendor:'CDW',
  sku:'FPR1140-NGFW-K9',
  productUrl:'https://www.cisco.com/site/us/en/products/security/firewalls/firepower-1000-series/index.html',
  poNumber:'=1+1',
 });
 plan=addCustomItem(plan,{
  item:'=Malicious Custom Item',
  category:'other',
  qty:2,
  unit:'ea',
  unitCost:99.95,
  vendor:'Amazon Business',
  productUrl:'https://example.com/item?id=42&ref=atlas',
 });
 plan=updateEstimateSettings(plan,{taxPct:7.5,contingencyPct:5,laborHours:12,laborRate:110});

 const csvText=estimateCsv(plan,mats,{projectName:req.name,users:req.users,wiredDrops:req.wired});
 assert.equal(csvText.charCodeAt(0),0xFEFF,'UTF-8 BOM for Excel');
 assert.match(csvText,/Product URL/);
 assert.match(csvText,/https:\/\/example\.com\/item\?id=42&ref=atlas/);
 assert.ok(csvText.includes(`"'=Malicious Custom Item"`),'CSV neutralizes leading = formula injection');
 assert.ok(csvText.includes(`"'=1+1"`),'CSV neutralizes PO formula injection');
 assert.match(csvText,/GRAND TOTAL/i);

 const tsvText=estimateTsv(plan,mats,{projectName:req.name,users:req.users,wiredDrops:req.wired});
 assert.ok(tsvText.includes('\t'),'TSV uses tab separators for direct Google Sheets / Excel paste');
 assert.match(tsvText,/GRAND TOTAL/i);

 const pdfBytes=buildEstimatePdf({
  projectName:req.name,
  scaleLabel:'Branch',
  plan,
  materials:mats,
  users:req.users,
  wiredDrops:req.wired,
  deadline:'2027-03-01',
 });
 const pdfStr=new TextDecoder('latin1').decode(pdfBytes);
 assert.ok(pdfStr.startsWith('%PDF-1.4\n'),'valid PDF 1.4 header');
 assert.ok(pdfStr.includes('\nxref\n')&&pdfStr.trimEnd().endsWith('%%EOF'),'valid PDF xref + EOF trailer');
 assert.match(pdfStr,/\/Subtype \/Link/,'PDF embeds clickable product URL annotations');
 assert.ok(pdfStr.includes('https://example.com/item?id=42&ref=atlas'),'PDF URI annotation carries exact product link');
 assert.ok(pdfStr.includes('GRAND TOTAL'),'PDF renders financial summary');
});

test('round-1 checker & auditor invariants: trailing spaces, custom receiving/CSV parity, ordered-basis deduplication, custom labor/shipping buckets, received lead-time clear, WinAnsi PDF bytes & backup caps',()=>{
 // 1. Trailing spaces preserved during typing
 let p=setMaterialSpec(undefined,sampleMats[0],{vendor:'Graybar '});
 assert.equal(Object.values(p.specs!)[0].vendor,'Graybar ');

 // 2. Custom physical items count in logisticsSummary and receiving.csv, and Received items clear leadTimeRisk
 p=addCustomItem(p,{item:'Corning CCH-01U',category:'rack',qty:2,unit:'ea',unitCost:300,leadTimeDays:45});
 assert.equal(estimateSummary(p,[],{deadline:'2026-12-25',today:'2026-12-19'}).leadTimeRisk,true);
 p=setReceivingQuantity(p,{item:'Corning CCH-01U',category:'rack',unit:'ea'},'received',2);
 assert.equal(logisticsSummary(p,[]).receivedLines,1);
 assert.equal(logisticsSummary(p,[]).outsidePlanLines,0);
 assert.match(logisticsFiles(p,[])['project/logistics/receiving.csv'],/"Corning CCH-01U","rack","ea",2,,2,0,"Received"/);
 assert.equal(estimateSummary(p,[],{deadline:'2026-12-25',today:'2026-12-19'}).leadTimeRisk,false,'received line no longer triggers schedule risk');

 // 3. Ordered basis allocates proportionally across duplicate planned + custom keys (never double-bills)
 let dup=addCustomItem(undefined,{item:sampleMats[1].item,category:'cabling',qty:1,unit:'box',unitCost:250});
 dup=setMaterialSpec(dup,sampleMats[1],{unitCost:250});
 dup=markAllOrderedAsPlanned(dup,[sampleMats[1]]); // 4 planned + 1 custom = 5 ordered
 dup=updateEstimateSettings(dup,{qtyBasis:'ordered',useReferenceCosts:false});
 const dupRows=estimateRows(dup,[sampleMats[1]]);
 assert.deepEqual(dupRows.map(r=>r.billableQty),[4,1]);
 assert.equal(estimateSummary(dup,[sampleMats[1]]).materialsSubtotal,1250);

 // 4. Custom labor and shipping lines route into laborSubtotal and shippingTotal (not materialsSubtotal or shippingPct base)
 let srv=addCustomItem(undefined,{item:'Splicing subcontractor',category:'labor',qty:1,unit:'lot',unitCost:1000});
 srv=addCustomItem(srv,{item:'Lift gate freight',category:'shipping',qty:1,unit:'lot',unitCost:500});
 srv=updateEstimateSettings(srv,{shippingPct:10,taxPct:8,contingencyPct:0,laborHours:0,useReferenceCosts:false});
 const srvSum=estimateSummary(srv,[]);
 assert.equal(srvSum.materialsSubtotal,0);
 assert.equal(srvSum.laborSubtotal,1000);
 assert.equal(srvSum.shippingTotal,500,'10% shippingPct applies only to physical materials ($0), not to freight/labor');
 assert.equal(srvSum.taxTotal,0);

 // 5. Backup/restore cap parity on extreme leadTimeDays / laborHours / taxPct
 let capped=addCustomItem(undefined,{item:'Long lead',category:'active',qty:1,unit:'ea',unitCost:100,leadTimeDays:99999});
 capped=updateEstimateSettings(capped,{laborHours:5_000_000,taxPct:99});
 assert.deepEqual(restoreLogisticsBackup(logisticsBackup(capped)),capped);

 // 6. WinAnsi single-byte PDF encoding for Latin-1 accents + percent-encoded non-ASCII URLs
 const encUrl=normalizeProductUrl('https://example.com/café?x=1');
 assert.equal(encUrl,'https://example.com/caf%C3%A9?x=1');
 const latPdf=buildEstimatePdf({projectName:'Zürich Café',materials:[{item:'Señor Panel 24°',qty:1,unit:'ea',category:'rack'}],generatedDate:'2026-12-19'});
 const latStr=Buffer.from(latPdf).toString('latin1');
 assert.ok(latStr.includes('(Z\xFCrich Caf\xE9)'),'WinAnsi single-byte Latin-1 preserved without UTF-8 Ã garbling');
 assert.ok(!latStr.includes('\xC3\xBC')&&!latStr.includes('\xC3\xA9'),'no UTF-8 multi-byte sequences in WinAnsi stream');
});

