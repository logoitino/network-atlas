import {test} from 'node:test';
import assert from 'node:assert/strict';
import {areaText,unitSystem,M2_TO_FT2} from '../src/planner/units.ts';
import {quickDesign} from '../src/planner/studio.ts';
import {AP_RULE_WHY,apRuleWhy} from '../src/planner/wifi.ts';

test('v52 units: areaText shows m² for metric and ft² for US readers', () => {
 assert.equal(areaText(320,'metric'),'320 m²');
 assert.equal(areaText(320,'us'),'3,444 ft²');
 assert.equal(areaText(150,'us'),`${Math.round(150*M2_TO_FT2).toLocaleString('en-US')} ft²`);
 assert.equal(areaText(8,'us'),'86 ft²');
});

test('v52 units: node (no browser) stays metric, so exports and existing text are unchanged', () => {
 assert.equal(unitSystem(),'metric');
 const d=quickDesign({scale:'branch',users:40,vendor:'any'} as never);
 const wifi=d.checks.find(c=>c.id==='wifi:aps');
 assert.ok(wifi, 'branch plan has a Wi-Fi AP check');
 assert.match(String(wifi!.detail),/320 m² at 150 m²\/AP/);
 const area=d.inferred.find(i=>i.key==='constraints.floorAreaM2');
 assert.equal(area?.value,320,'value stays in m²');
 assert.match(area!.why,/8 m² per person/);
});

test('v52 units: the AP rule text keeps its sourced wording and only swaps the unit', () => {
 assert.equal(apRuleWhy(),AP_RULE_WHY,'node is metric, so the text is the audited original');
 assert.match(AP_RULE_WHY,/150 m² per AP/);
});
