import assert from 'node:assert/strict';
import test from 'node:test';
import { blueprintGeometry, blueprintProjection, BLUEPRINT_HOME, BLUEPRINT_PLAN } from '../src/ui/studio/blueprint3d.ts';

const trace = [{x:40,y:20},{x:440,y:20},{x:440,y:120},{x:140,y:120},{x:140,y:320},{x:40,y:320}];
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test('the floor fills the concave trace, not its bounds, for either winding', () => {
  for (const points of [trace, [...trace].reverse(), [...trace, trace[0]]]) {
    const model = blueprintGeometry(points, 480, 360, 80)!;
    assert.equal(model.ring.length, 6);
    let area = 0;
    for (const [a,b,c] of model.floor) {
      const [p,q,r] = [model.ring[a], model.ring[b], model.ring[c]];
      const a2 = (q.z-p.z)*(r.x-p.x) - (q.x-p.x)*(r.z-p.z);
      assert.ok(a2 > 0, 'floor normal points up');
      area += a2/2;
      const x = (p.x+q.x+r.x)/3, z = (p.z+q.z+r.z)/3;
      assert.ok(x <= -.25 || z <= -.125, 'triangle is inside the traced L');
    }
    close(area, 60000/(400*400));
    assert.deepEqual(model.edges, [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0]]);
  }
});

test('source pixels share the same scale and positive axes as the floor and pins', () => {
  const model = blueprintGeometry(trace, 480, 360, 80, [{x:90,y:120,label:'Entry'},{x:NaN,y:20,label:'Invalid'}])!;
  close(model.height, .2);
  close(model.ring[1].x - model.ring[0].x, 1);
  close(model.ring[5].z - model.ring[0].z, .75);
  assert.equal(model.pins.length, 1);
  const pin = model.pins[0];
  close(pin.x - model.ring[0].x, .125);
  close(pin.z - model.ring[0].z, .25);
  assert.equal(pin.label, 'Entry');
  assert.equal(blueprintGeometry(trace,480,360,80,[{x:90,y:120,label:'Entry',ordinal:2}])!.pins[0].ordinal,2);
});

test('plan view preserves image orientation, with a usable raised default view', () => {
  const model = blueprintGeometry(trace, 480, 360, 80)!;
  const plan = blueprintProjection(BLUEPRINT_PLAN);
  const initial = blueprintProjection(BLUEPRINT_HOME);
  const [nw,ne] = model.ring;
  const sw = model.ring[5];
  close(plan.point(nw, 0).x, nw.x);
  close(plan.point(nw, 0).y, nw.z);
  assert.ok(plan.point(ne, 0).x > plan.point(nw, 0).x);
  assert.ok(plan.point(sw, 0).y > plan.point(nw, 0).y);
  close(plan.point(nw, 0).y, plan.point(nw, model.height).y);
  assert.ok(initial.point(nw, model.height).y < initial.point(nw, 0).y);
  for (const corner of model.ring) for (const height of [0, model.height]) {
    const p = initial.point(corner, height - model.height/2);
    assert.ok(Math.hypot(p.x,p.y) < model.radius);
  }
});

test('invalid or degenerate input does not produce renderable geometry', () => {
  assert.equal(blueprintGeometry(trace, 0, 360, 80), null);
  assert.equal(blueprintGeometry(trace, 480, 360, NaN), null);
  assert.equal(blueprintGeometry(trace.slice(0,2), 480, 360, 80), null);
  assert.equal(blueprintGeometry([{x:0,y:0},{x:1,y:1},{x:2,y:2}], 480, 360, 80), null);
});
