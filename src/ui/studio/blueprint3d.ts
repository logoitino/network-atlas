import { ShapeUtils, Vector2 } from 'three';

export type BlueprintPoint = {x: number; y: number};
export type BlueprintMarker = BlueprintPoint & {label: string; kind?: string; ordinal?:number};
export type BlueprintView = {azimuth: number; elevation: number; zoom: number};
type GroundPoint = {x: number; z: number};
export type BlueprintModel = NonNullable<ReturnType<typeof blueprintGeometry>>;

export const BLUEPRINT_HOME: BlueprintView = {azimuth: -.52, elevation: .94, zoom: 1};
export const BLUEPRINT_PLAN: BlueprintView = {azimuth: 0, elevation: Math.PI/2, zoom: 1};

export function blueprintGeometry(points: readonly BlueprintPoint[], width: number, height: number, wallHeight: number, markers: readonly BlueprintMarker[] = []) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(wallHeight) || width <= 0 || height <= 0 || wallHeight < 0) return null;
  const inSource = ({x,y}: BlueprintPoint) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= width && y <= height;
  const same = (a: BlueprintPoint, b: BlueprintPoint) => a.x === b.x && a.y === b.y;
  const outline: BlueprintPoint[] = [];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of points) {
    if (!inSource(p)) return null;
    if (outline.length && same(outline[outline.length-1],p)) continue;
    outline.push(p);
    minX = Math.min(minX,p.x); maxX = Math.max(maxX,p.x);
    minZ = Math.min(minZ,p.y); maxZ = Math.max(maxZ,p.y);
  }
  if (outline.length > 1 && same(outline[0],outline[outline.length-1])) outline.pop();
  if (outline.length < 3 || maxX === minX || maxZ === minZ) return null;

  // One scale for x, z and wall height: no stretching to the image or viewport aspect.
  // Source x runs right (+X); source y runs down (+Z). The plan camera looks down +Y.
  const scale = Math.max(maxX-minX,maxZ-minZ,wallHeight);
  const centerX = minX + (maxX-minX)/2, centerZ = minZ + (maxZ-minZ)/2;
  const ground = ({x,y}: BlueprintPoint): GroundPoint => ({x:(x-centerX)/scale,z:(y-centerZ)/scale});
  const ring = outline.map(ground);
  const floor: [number,number,number][] = [];
  for (const [a,b,c] of ShapeUtils.triangulateShape(ring.map(p => new Vector2(p.x,p.z)),[])) {
    const [p,q,r] = [ring[a],ring[b],ring[c]];
    const up = (q.z-p.z)*(r.x-p.x) - (q.x-p.x)*(r.z-p.z);
    if (up) floor.push(up > 0 ? [a,b,c] : [a,c,b]);
  }
  if (!floor.length) return null;
  const edges = ring.map((_,i): [number,number] => [i,(i+1)%ring.length]);
  const pins = markers.filter(inSource).map((p,i) => ({...ground(p),label:p.label,kind:p.kind,ordinal:p.ordinal??i+1}));
  const elevation = wallHeight/scale;
  let radius = 0;
  for (const {x,z} of ring) radius = Math.max(radius,Math.hypot(x,z,elevation/2));
  for (const {x,z} of pins) radius = Math.max(radius,Math.hypot(x,z,elevation/2));
  return {ring,floor,edges,pins,height:elevation,radius};
}

// Identical camera basis for WebGL and the offline SVG, including the top-down pole.
export function blueprintProjection({azimuth,elevation}: BlueprintView) {
  const sa = Math.sin(azimuth), ca = Math.cos(azimuth), se = Math.sin(elevation), ce = Math.cos(elevation);
  const forward = [sa*ce,se,ca*ce] as const;
  const up = [-sa*se,ce,-ca*se] as const;
  return {forward,up,point: ({x,z}: GroundPoint, y: number) => ({
    x: ca*x-sa*z, y: -(up[0]*x+up[1]*y+up[2]*z), depth: forward[0]*x+forward[1]*y+forward[2]*z,
  })};
}
