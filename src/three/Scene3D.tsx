// 3D mode: units are glowing glass platforms on a circuit board, buses are light tubes,
// bytes are small cubes flying along the active paths. Camera glides to the active unit;
// orbit with mouse or touch (one finger rotate, two fingers zoom).
import { useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, RoundedBox, Edges } from '@react-three/drei';
import * as THREE from 'three';
import { useLab } from '../ui/store';
import { flowsFor, type Flow } from '../ui/Diagram';
import { hex } from '../ui/ValueTip';
import { REG16, SREG, type CpuSnapshot } from '../core/types';
import type { OrbitControls as OrbitImpl } from 'three-stdlib';

const COLORS = { data: '#38bdf8', addr: '#fbbf24', ctrl: '#f472b6' } as const;
const K = 1 / 50;
const toW = (x: number, y: number, h = 0.32) => new THREE.Vector3((x - 500) * K, h, (y - 345) * K);

interface Unit { id: string; x: number; y: number; w: number; h: number; label: string; sub?: string; color: string; height?: number }
const UNITS: Unit[] = [
  { id: 'mem', x: 16, y: 60, w: 150, h: 180, label: 'الذاكرة', sub: '1 MB', color: '#7dd3fc', height: 0.7 },
  { id: 'io', x: 16, y: 340, w: 150, h: 100, label: 'منافذ I/O', color: '#c4b5fd' },
  { id: 'bcu', x: 282, y: 196, w: 110, h: 84, label: 'Bus Control', color: '#a5b4fc' },
  { id: 'sigma', x: 300, y: 80, w: 60, h: 60, label: 'Σ', sub: 'seg×10H + off', color: '#fbbf24' },
  { id: 'segs', x: 420, y: 56, w: 160, h: 148, label: 'CS DS SS ES', color: '#a5b4fc' },
  { id: 'reg:IP', x: 420, y: 232, w: 160, h: 32, label: 'IP', color: '#a5b4fc' },
  { id: 'queue', x: 640, y: 236, w: 294, h: 44, label: 'Queue', color: '#38bdf8' },
  { id: 'decoder', x: 890, y: 360, w: 80, h: 110, label: 'Decoder', color: '#f472b6' },
  { id: 'alu', x: 700, y: 400, w: 170, h: 80, label: 'ALU', color: '#38bdf8', height: 0.55 },
  { id: 'gp', x: 290, y: 374, w: 200, h: 186, label: 'AX BX CX DX', color: '#c4b5fd' },
  { id: 'pi', x: 520, y: 374, w: 120, h: 186, label: 'SP BP SI DI', color: '#c4b5fd' },
  { id: 'flags', x: 700, y: 560, w: 264, h: 66, label: 'FLAGS', color: '#f472b6' },
];

function unitActive(u: Unit, units: Set<string>) {
  if (units.has(u.id)) return true;
  if (u.id === 'segs') return [...units].some((x) => x.startsWith('seg:'));
  if (u.id === 'gp') return [...units].some((x) => /^reg:(A|B|C|D)[XLH]$/.test(x));
  if (u.id === 'pi') return [...units].some((x) => /^reg:(SP|BP|SI|DI)$/.test(x));
  return false;
}

/** Convert our SVG path strings (M/H/V/C/L) into a 3D polyline curve on the board. */
function pathToCurve(d: string, h = 0.06): THREE.CurvePath<THREE.Vector3> {
  const tokens = d.match(/[MHVLC]|-?[\d.]+/g) ?? [];
  const pts: THREE.Vector3[] = [];
  let x = 0, y = 0, i = 0;
  while (i < tokens.length) {
    const c = tokens[i++];
    if (c === 'M' || c === 'L') { x = +tokens[i++]; y = +tokens[i++]; }
    else if (c === 'H') x = +tokens[i++];
    else if (c === 'V') y = +tokens[i++];
    else if (c === 'C') { i += 4; x = +tokens[i++]; y = +tokens[i++]; }
    else continue;
    pts.push(toW(x, y, h));
  }
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let k = 1; k < pts.length; k++) if (pts[k].distanceTo(pts[k - 1]) > 1e-4) path.add(new THREE.LineCurve3(pts[k - 1], pts[k]));
  return path;
}

function Board() {
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 720;
    const g = c.getContext('2d')!;
    g.fillStyle = '#07111f'; g.fillRect(0, 0, 1024, 720);
    g.strokeStyle = 'rgba(56,189,248,0.07)'; g.lineWidth = 1;
    for (let x = 0; x < 1024; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 720); g.stroke(); }
    for (let y = 0; y < 720; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
    // decorative traces
    g.strokeStyle = 'rgba(148,163,184,0.10)'; g.lineWidth = 2;
    let s = 7;
    const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    for (let k = 0; k < 70; k++) {
      let x = rnd() * 1024, y = rnd() * 720;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 4; j++) { if (rnd() > 0.5) x += (rnd() - 0.5) * 220; else y += (rnd() - 0.5) * 160; g.lineTo(x, y); }
      g.stroke();
      g.fillStyle = 'rgba(148,163,184,0.16)'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} receiveShadow>
      <planeGeometry args={[26, 18]} />
      <meshStandardMaterial map={tex} roughness={0.85} metalness={0.2} />
    </mesh>
  );
}

function Platform({ u, active, children }: { u: Unit; active: boolean; children?: React.ReactNode }) {
  const mat = useRef<THREE.MeshPhysicalMaterial>(null);
  const light = useRef<THREE.PointLight>(null);
  const height = u.height ?? 0.4;
  const pos = toW(u.x + u.w / 2, u.y + u.h / 2, height / 2 + 0.02);
  useFrame((_, dt) => {
    const k = 1 - Math.pow(0.001, dt);
    if (mat.current) mat.current.emissiveIntensity += ((active ? 0.75 : 0.07) - mat.current.emissiveIntensity) * k;
    if (light.current) light.current.intensity += ((active ? 2.2 : 0) - light.current.intensity) * k;
  });
  const isSigma = u.id === 'sigma';
  return (
    <group position={pos}>
      {isSigma ? (
        <mesh castShadow>
          <cylinderGeometry args={[u.w * K * 0.55, u.w * K * 0.55, height, 40]} />
          <meshPhysicalMaterial ref={mat} color={u.color} emissive={u.color} emissiveIntensity={0.12} transmission={0.55} roughness={0.15} thickness={0.6} transparent opacity={0.85} />
        </mesh>
      ) : (
        <RoundedBox args={[u.w * K, height, u.h * K]} radius={0.06} smoothness={3} castShadow>
          <meshPhysicalMaterial ref={mat} color="#13203a" emissive={u.color} emissiveIntensity={0.08} transmission={0.35} roughness={0.18} thickness={0.8} transparent opacity={0.88} clearcoat={1} clearcoatRoughness={0.2} />
          <Edges color={active ? u.color : '#3b4d6b'} threshold={15} />
        </RoundedBox>
      )}
      <pointLight ref={light} color={u.color} distance={4} intensity={0} position={[0, height + 0.4, 0]} />
      {children}
    </group>
  );
}

/** Label content (plain DOM, positioned by <Projector/>). */
function LabelBody({ u, cpu }: { u: Unit; cpu: CpuSnapshot }) {
  let body: React.ReactNode = u.sub ? <small>{u.sub}</small> : null;
  if (u.id === 'segs') body = <span className="l3-vals">{SREG.map((s, i) => <span key={s}><i>{s}</i>{hex(cpu.sregs[i])}</span>)}</span>;
  if (u.id === 'reg:IP') body = <span className="l3-vals"><span>{hex(cpu.ip)}</span></span>;
  if (u.id === 'gp') body = <span className="l3-vals">{[0, 3, 1, 2].map((i) => <span key={i}><i>{REG16[i]}</i>{hex(cpu.regs[i])}</span>)}</span>;
  if (u.id === 'pi') body = <span className="l3-vals">{[4, 5, 6, 7].map((i) => <span key={i}><i>{REG16[i]}</i>{hex(cpu.regs[i])}</span>)}</span>;
  if (u.id === 'flags') body = <span className="l3-vals mono">{['OF', 'SF', 'ZF', 'AF', 'PF', 'CF'].map((f) => { const b = { OF: 11, SF: 7, ZF: 6, AF: 4, PF: 2, CF: 0 }[f]!; return <span key={f}><i>{f}</i>{(cpu.undef >> b) & 1 ? '?' : (cpu.flags >> b) & 1}</span>; })}</span>;
  return <><b>{u.id === 'reg:IP' ? 'IP' : u.label}</b>{body}</>;
}

const anchorOf = (u: Unit) => toW(u.x + u.w / 2, u.y + u.h / 2, (u.height ?? 0.4) + 0.12);

/** Projects every label anchor to screen space each frame and moves the DOM labels. */
function Projector({ nodes }: { nodes: React.MutableRefObject<Record<string, HTMLDivElement | null>> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    for (const u of UNITS) {
      const el = nodes.current[u.id];
      if (!el) continue;
      v.copy(anchorOf(u)).project(camera);
      const hidden = v.z > 1 || v.z < -1;
      el.style.opacity = hidden ? '0' : '';
      el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    }
  });
  return null;
}

function Tube({ f, base }: { f: Flow; base?: boolean }) {
  const curve = useMemo(() => pathToCurve(f.d, base ? 0.04 : 0.09), [f.d, base]);
  const geo = useMemo(() => new THREE.TubeGeometry(curve, Math.max(16, curve.curves.length * 12), base ? 0.025 : 0.05, 8, false), [curve, base]);
  const color = COLORS[f.kind];
  return (
    <group>
      <mesh geometry={geo}>
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={base ? 0.25 : 2.2} transparent opacity={base ? 0.35 : 0.95} toneMapped={false} />
      </mesh>
      {!base && <Bytes curve={curve} color={color} />}
    </group>
  );
}

/** Small glowing cubes flying along the path (the "bytes"). */
function Bytes({ curve, color }: { curve: THREE.Curve<THREE.Vector3>; color: string }) {
  const refs = useRef<THREE.Mesh[]>([]);
  const t0 = useRef(performance.now());
  useFrame(() => {
    const t = (performance.now() - t0.current) / 1000;
    refs.current.forEach((m, i) => {
      if (!m) return;
      const u = ((t * 0.65 + i / 3) % 1 + 1) % 1;
      m.position.copy(curve.getPointAt(u));
      m.position.y += 0.08;
      m.rotation.set(t * 2 + i, t * 3 + i, 0);
      const s = Math.sin(u * Math.PI);
      m.scale.setScalar(0.6 + s * 0.6);
    });
  });
  return (
    <>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(m) => { if (m) refs.current[i] = m; }}>
          <boxGeometry args={[0.16, 0.16, 0.16]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={3} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

const BASE_BUSES: Flow[] = [
  { id: 'ab', kind: 'addr', d: 'M196,70 V440' },
  { id: 'db', kind: 'data', d: 'M214,70 V440' },
  { id: 'cb', kind: 'ctrl', d: 'M232,70 V440' },
  { id: 'ib', kind: 'data', d: 'M300,318 H960' },
  { id: 'm1', kind: 'addr', d: 'M166,110 H300' },
  { id: 'm2', kind: 'data', d: 'M166,150 H214' },
  { id: 'm3', kind: 'ctrl', d: 'M166,190 H232' },
];

function CameraRig({ target, controls }: { target: THREE.Vector3; controls: React.RefObject<OrbitImpl | null> }) {
  const { camera, size } = useThree();
  const idleUntil = useRef(0);
  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    if (performance.now() < idleUntil.current) return;
    const k = 1 - Math.pow(0.15, dt);
    c.target.lerp(target, k);
    const far = Math.min(2.4, Math.max(1, 1.9 / (size.width / size.height)));
    const desired = target.clone().add(new THREE.Vector3(0, 12.5 * far, 10.5 * far));
    camera.position.lerp(desired, k * 0.6);
    c.update();
  });
  useMemo(() => {
    const c = controls.current;
    if (c) c.addEventListener('start', () => { idleUntil.current = performance.now() + 5000; });
  }, [controls.current]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function SceneContent({ nodes }: { nodes: React.MutableRefObject<Record<string, HTMLDivElement | null>> }) {
  const L = useLab();
  const rec = L.record;
  const st = L.stage;
  const { flows, units } = useMemo(() => (rec && st && L.animating ? flowsFor(rec, st) : { flows: [] as Flow[], units: new Set<string>() }), [rec, st, L.animating]);
  const controls = useRef<OrbitImpl | null>(null);
  const target = useMemo(() => {
    const act = UNITS.filter((u) => unitActive(u, units));
    if (!act.length) return new THREE.Vector3(0, 0, 0.5);
    const v = new THREE.Vector3();
    act.forEach((u) => v.add(toW(u.x + u.w / 2, u.y + u.h / 2, 0)));
    return v.divideScalar(act.length).multiplyScalar(0.45);
  }, [units]);

  return (
    <>
      <color attach="background" args={['#0b1220']} />
      <fog attach="fog" args={['#0b1220', 18, 40]} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[6, 12, 6]} intensity={1.1} castShadow />
      <hemisphereLight args={['#8fb7ff', '#0b1220', 0.4]} />
      <Board />
      {BASE_BUSES.map((f) => <Tube key={f.id} f={f} base />)}
      {UNITS.map((u) => {
        const a = unitActive(u, units);
        return (
          <group key={u.id}>
            <Platform u={u} active={a} />
          </group>
        );
      })}
      {flows.map((f) => <Tube key={`${rec?.index}-${st?.kind}-${f.id}`} f={f} />)}
      <OrbitControls ref={controls} enableDamping dampingFactor={0.08} enablePan={false} minDistance={6} maxDistance={40} maxPolarAngle={Math.PI / 2.15} />
      <CameraRig target={target} controls={controls} />
      <Projector nodes={nodes} />
    </>
  );
}

export default function Scene3D() {
  const L = useLab();
  const cpu = L.viewCpu();
  const nodes = useRef<Record<string, HTMLDivElement | null>>({});
  const units = useMemo(() => (L.record && L.stage && L.animating ? flowsFor(L.record, L.stage).units : new Set<string>()), [L.record, L.stage, L.animating]);
  return (
    <div className="scene3d">
      <Canvas shadows={{ type: THREE.PCFShadowMap }} dpr={[1, 1.75]} camera={{ position: [0, 12.5, 10.5], fov: 45 }} gl={{ antialias: true, powerPreference: 'high-performance' }}>
        <SceneContent nodes={nodes} />
      </Canvas>
      <div className="l3-layer" aria-hidden>
        {UNITS.map((u) => (
          <div key={u.id} ref={(el) => { nodes.current[u.id] = el; }} className={`l3 ${unitActive(u, units) ? 'on' : ''}`}>
            <LabelBody u={u} cpu={cpu} />
          </div>
        ))}
      </div>
      <div className="scene-hint">اسحب للتدوير · اقرص أو مرّر للتقريب</div>
    </div>
  );
}
