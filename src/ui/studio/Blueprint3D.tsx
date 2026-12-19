import {useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent} from 'react';
import * as THREE from 'three';
import {BLUEPRINT_HOME, BLUEPRINT_PLAN, blueprintGeometry, blueprintProjection, type BlueprintMarker, type BlueprintModel, type BlueprintPoint, type BlueprintView} from './blueprint3d.ts';

type Props = {points: readonly BlueprintPoint[]; width: number; height: number; wallHeight: number; markers?: readonly BlueprintMarker[]};
const FLOOR = '#b9d1ce', EDGE = '#577976', PIN = '#126b57';
const WALLS = ['#c2d4d4','#d2e1de','#e0ebe7','#ebf3ef'];
const FRAME_PAD = 1.17;
const clamp = (n: number, min: number, max: number) => Math.min(max,Math.max(min,n));
const zoomBy = (v: BlueprintView, f: number): BlueprintView => ({...v,zoom:clamp(v.zoom*f,.65,4)});
const orbit = (v: BlueprintView, dx: number, dy: number): BlueprintView => ({...v,azimuth:(v.azimuth+dx)%(2*Math.PI),elevation:clamp(v.elevation+dy,.14,Math.PI/2)});
const wallFill = (dx: number, dz: number) => WALLS[Math.round(3*Math.abs(dx)/Math.hypot(dx,dz))] ?? WALLS[1];
const pinDiameter = (model: BlueprintModel) => model.radius*.14;

const frameStyle: CSSProperties = {minWidth:0,border:'1px solid #d7e4e3',borderRadius:12,background:'#fff',color:'#14232b'};
const barStyle: CSSProperties = {display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,padding:'10px 12px'};
const actionStyle: CSSProperties = {display:'flex',flexWrap:'wrap',gap:6};
const viewStyle: CSSProperties = {position:'relative',height:'clamp(240px, 38vw, 390px)',overflow:'hidden',background:'radial-gradient(ellipse at 50% 35%, #f8fcfb, #e1ecec)',borderBlock:'1px solid #d7e4e3',touchAction:'none'};
const layerStyle: CSSProperties = {position:'absolute',inset:0,width:'100%',height:'100%',display:'block',pointerEvents:'none'};
const chipStyle: CSSProperties = {display:'inline-grid',placeItems:'center',minWidth:'1.8em',height:'1.8em',borderRadius:99,background:PIN,color:'#fff',fontWeight:700,flexShrink:0,fontSize:11};

function buildScene(model: BlueprintModel) {
  const root = new THREE.Group();
  const disposables: {dispose: () => void}[] = [];
  const own = <T extends {dispose: () => void},>(object: T) => (disposables.push(object),object);
  const geometry = (positions: number[]) => own(new THREE.BufferGeometry()).setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  const surface = {polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1};
  const floor = geometry(model.ring.flatMap(({x,z}) => [x,0,z])).setIndex(model.floor.flat());
  root.add(new THREE.Mesh(floor,own(new THREE.MeshBasicMaterial({color:FLOOR,...surface}))));

  const walls: number[] = [], colors: number[] = [], perimeter: number[] = [], seams: number[] = [];
  const h = model.height;
  for (const [a,b] of model.edges) {
    const p = model.ring[a], q = model.ring[b];
    perimeter.push(p.x,h,p.z,q.x,h,q.z);
    if (!h) continue;
    walls.push(p.x,0,p.z,q.x,0,q.z,q.x,h,q.z,p.x,0,p.z,q.x,h,q.z,p.x,h,p.z);
    const tint = new THREE.Color(wallFill(q.x-p.x,q.z-p.z));
    for (let corner=0;corner<6;corner++) colors.push(tint.r,tint.g,tint.b);
    seams.push(p.x,0,p.z,q.x,0,q.z,p.x,0,p.z,p.x,h,p.z);
  }
  if (walls.length) {
    const shell = geometry(walls).setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    // The exterior trace is a zero-thickness shell: each segment meets its neighbors at the original vertex.
    root.add(new THREE.Mesh(shell,own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide,vertexColors:true,...surface}))));
    root.add(new THREE.LineSegments(geometry(seams),own(new THREE.LineBasicMaterial({color:'#8da6a2'}))));
  }
  root.add(new THREE.LineSegments(geometry(perimeter),own(new THREE.LineBasicMaterial({color:EDGE}))));

  const d = pinDiameter(model);
  model.pins.forEach(({x,z,ordinal},i) => {
    const tile = document.createElement('canvas'); tile.width = tile.height = 96;
    const ink = tile.getContext('2d');
    if (!ink) return;
    ink.beginPath(); ink.arc(48,48,43,0,2*Math.PI);
    ink.fillStyle = PIN; ink.fill(); ink.strokeStyle = '#fff'; ink.lineWidth = 5; ink.stroke();
    ink.font = `700 ${i < 99 ? 45 : 33}px system-ui`;
    ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.fillStyle = '#fff'; ink.fillText(String(ordinal),48,50,76);
    const map = own(new THREE.CanvasTexture(tile)); map.colorSpace = THREE.SRGBColorSpace;
    // Annotations stay legible when the orbit places a wall between the viewer and a marker.
    const sprite = new THREE.Sprite(own(new THREE.SpriteMaterial({map,depthTest:false,depthWrite:false})));
    sprite.position.set(x,d/4,z); sprite.scale.set(d,d,1); sprite.renderOrder = i+1; root.add(sprite);
  });
  return {root,dispose:() => { for (const object of disposables) object.dispose(); }};
}

function SvgBlueprint({model,view}: {model: BlueprintModel; view: BlueprintView}) {
  const projection = blueprintProjection(view), scale = view.zoom / (model.radius*FRAME_PAD);
  const project = (p: BlueprintModel['ring'][number], y: number) => {
    const q = projection.point(p,y-model.height/2);
    return {...q,x:q.x*scale,y:q.y*scale};
  };
  const floor = model.ring.map(p => project(p,0));
  const top = model.ring.map(p => project(p,model.height));
  const polygon = (ps: typeof floor) => ps.map(({x,y}) => `${x},${y}`).join(' ');
  const faces = model.height ? model.edges.map(([a,b]) => ({depth:(floor[a].depth+floor[b].depth)/2,
    el:<polygon key={`wall-${a}`} points={polygon([floor[a],floor[b],top[b],top[a]])} fill={wallFill(model.ring[b].x-model.ring[a].x,model.ring[b].z-model.ring[a].z)} stroke={EDGE} strokeWidth="1" vectorEffect="non-scaling-stroke"/>,
  })) : [];
  const d = pinDiameter(model);
  const pins = model.pins.map((p,i) => {
    const {x,y} = project(p,d/4);
    return <g key={`pin-${i}`}>
      <circle cx={x} cy={y} r={d*scale*.45} fill={PIN} stroke="#fff" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
      <text x={x} y={y} dy=".34em" textAnchor="middle" fill="#fff" fontSize={d*scale*(i < 99 ? .48 : .34)} fontWeight="700">{p.ordinal}</text>
    </g>;
  });
  return <svg data-blueprint-fallback="" aria-hidden="true" viewBox="-1 -1 2 2" style={layerStyle}>
    <polygon points={polygon(floor)} fill={FLOOR} stroke={EDGE} strokeWidth="1" vectorEffect="non-scaling-stroke"/>
    {faces.sort((a,b) => a.depth-b.depth).map(({el}) => el)}
    {pins}
  </svg>;
}

export function Blueprint3D({points,width,height,wallHeight,markers}: Props) {
  const model = useMemo(() => blueprintGeometry(points,width,height,wallHeight,markers),[points,width,height,wallHeight,markers]);
  if (!model) return <p role="status">Trace a valid perimeter to preview it in 3D.</p>;
  return <BlueprintViewport model={model}/>;
}

function BlueprintViewport({model}: {model: BlueprintModel}) {
  const caption = useId();
  const hostRef = useRef<HTMLDivElement>(null);
  const [mode,setMode] = useState<'pending'|'webgl'|'svg'>('pending');
  const [view,setView] = useState(BLUEPRINT_HOME);
  const [dragging,setDragging] = useState(false);
  const drag = useRef<{id:number;x:number;y:number}|null>(null);
  const latest = useRef({model,view});
  const request = useRef<(() => void)|null>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true'); Object.assign(canvas.style,layerStyle,{visibility:'hidden'});
    const options = {alpha:true,antialias:true,powerPreference:'low-power' as const};
    let renderer: THREE.WebGLRenderer, context: WebGL2RenderingContext | null = null;
    try {
      context = canvas.getContext('webgl2',options) as WebGL2RenderingContext | null;
      if (!context) { setMode('svg'); return; }
      renderer = new THREE.WebGLRenderer({canvas,context,...options});
    } catch {
      context?.getExtension('WEBGL_lose_context')?.loseContext();
      setMode('svg'); return;
    }
    renderer.setClearColor(0,0);
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera();
    let mesh: ReturnType<typeof buildScene>|undefined, drawnModel: BlueprintModel|undefined;
    let raf = 0, stopped = false, ready = false, rw = 0, rh = 0, ratio = 0;
    const draw = () => {
      raf = 0;
      if (stopped) return;
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      try {
        const {model,view} = latest.current;
        if (drawnModel !== model) {
          if (mesh) { scene.remove(mesh.root); mesh.dispose(); mesh = undefined; }
          mesh = buildScene(model); scene.add(mesh.root); drawnModel = model;
        }
        const dpr = Math.min(window.devicePixelRatio||1,1.75,Math.sqrt(1_500_000/(w*h)),4096/Math.max(w,h));
        if (rw !== w || rh !== h || ratio !== dpr) {
          if (dpr !== ratio) renderer.setPixelRatio(dpr);
          renderer.setSize(w,h,false); rw = w; rh = h; ratio = dpr;
        }
        const {forward,up} = blueprintProjection(view);
        const r = model.radius, targetY = model.height/2, distance = 3*r;
        const span = r*FRAME_PAD/Math.min(w,h);
        camera.left = -span*w; camera.right = span*w; camera.top = span*h; camera.bottom = -span*h;
        camera.near = r*.1; camera.far = r*6; camera.zoom = view.zoom;
        camera.position.set(forward[0]*distance,targetY+forward[1]*distance,forward[2]*distance);
        camera.up.set(...up); camera.lookAt(0,targetY,0); camera.updateProjectionMatrix();
        renderer.render(scene,camera);
        if (!ready) { ready = true; canvas.style.visibility = ''; setMode('webgl'); }
      } catch { fallback(); }
    };
    const schedule = () => { if (!raf && !stopped) raf = requestAnimationFrame(draw); };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    const release = () => {
      if (stopped) return;
      stopped = true; request.current = null;
      cancelAnimationFrame(raf); observer?.disconnect(); window.removeEventListener('resize',schedule);
      canvas.removeEventListener('webglcontextlost',fallback);
      mesh?.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    };
    const fallback = () => { release(); setMode('svg'); };
    canvas.addEventListener('webglcontextlost',fallback);
    host.appendChild(canvas); observer?.observe(host); window.addEventListener('resize',schedule);
    request.current = schedule;
    schedule();
    return release;
  },[]);

  useEffect(() => { latest.current = {model,view}; request.current?.(); },[model,view]);
  useEffect(() => {
    const el = hostRef.current!;
    const wheel = (e: WheelEvent) => {
      if (document.activeElement !== el || e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault(); e.stopPropagation();
      const delta = e.deltaY*(e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
      setView(v => zoomBy(v,Math.exp(-clamp(delta,-200,200)*.003)));
    };
    el.addEventListener('wheel',wheel,{passive:false});
    return () => el.removeEventListener('wheel',wheel);
  },[]);

  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const actions: Record<string,(v:BlueprintView)=>BlueprintView> = {
      ArrowLeft:v=>orbit(v,-.16,0), ArrowRight:v=>orbit(v,.16,0), ArrowUp:v=>orbit(v,0,.12), ArrowDown:v=>orbit(v,0,-.12),
      '+':v=>zoomBy(v,1.2),'=':v=>zoomBy(v,1.2),'-':v=>zoomBy(v,1/1.2),Home:()=>BLUEPRINT_HOME,
    };
    const fn = Object.hasOwn(actions,e.key) ? actions[e.key] : undefined;
    if (fn) { e.preventDefault(); e.stopPropagation(); setView(fn); }
  };

  return <section className="blueprint-3d" aria-label="3D blueprint preview" style={frameStyle}>
    <div style={barStyle}>
      <strong style={{fontSize:13}}>Schematic model</strong>
      <div role="group" aria-label="Blueprint view controls" style={actionStyle}>
        <button type="button" title="Show the plan with the same orientation as the source image" onClick={() => setView(BLUEPRINT_PLAN)}>Plan view</button>
        <button type="button" onClick={() => setView(BLUEPRINT_HOME)}>Reset view</button>
        <button type="button" aria-label="Zoom out" disabled={view.zoom <= .65} onClick={() => setView(v => zoomBy(v,1/1.2))}>−</button>
        <button type="button" aria-label="Zoom in" disabled={view.zoom >= 4} onClick={() => setView(v => zoomBy(v,1.2))}>+</button>
      </div>
    </div>
    <div ref={hostRef} data-blueprint-renderer={mode} role="group" aria-label="Blueprint viewport" aria-describedby={caption} tabIndex={0}
      style={{...viewStyle,cursor:dragging?'grabbing':'grab'}} onKeyDown={key}
      onPointerDown={e => {
        if (e.button !== 0 || drag.current) return;
        e.currentTarget.focus({preventScroll:true});
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {id:e.pointerId,x:e.clientX,y:e.clientY}; setDragging(true);
      }} onPointerMove={e => {
        const last = drag.current;
        if (last?.id !== e.pointerId) return;
        const dx = e.clientX-last.x, dy = e.clientY-last.y;
        last.x = e.clientX; last.y = e.clientY;
        if (dx || dy) setView(v => orbit(v,-dx*.012,dy*.011));
      }} onLostPointerCapture={e => {
        if (drag.current?.id === e.pointerId) { drag.current = null; setDragging(false); }
      }}>
      {mode !== 'webgl' && <SvgBlueprint model={model} view={view}/>}
    </div>
    <p id={caption} style={{margin:0,padding:'8px 12px',color:'#40595f',fontSize:12}}>
      {mode === 'svg' && <strong>WebGL unavailable · SVG preview. </strong>}
      Exterior outline only; interior and construction details are not modeled. Drag or use arrow keys to orbit. Focus the view to scroll-zoom, or use − / +.
    </p>
    {model.pins.length > 0 && <ul aria-label="Blueprint markers" style={{display:'flex',flexWrap:'wrap',gap:'6px 14px',listStyle:'none',margin:0,padding:'0 12px 10px'}}>
      {model.pins.map(({label,kind,ordinal},i) => <li key={i} style={{display:'flex',alignItems:'baseline',gap:5,minWidth:0,maxWidth:'100%',overflowWrap:'anywhere'}}>
        <span style={chipStyle}>{ordinal}</span><span>{label}{kind && <small style={{color:'#40595f'}}> · {kind}</small>}</span>
      </li>)}
    </ul>}
  </section>;
}
