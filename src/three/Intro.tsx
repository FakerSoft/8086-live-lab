// Cinematic dive: a detailed DIP-40 8086 package slowly rotating. On «ادخل» the camera
// descends, passes through the lid into the die, whose circuits become the live architecture diagram.
// ~4 s, skippable (button, Esc, or tap «تخطي»), and skipped automatically for reduced-motion users.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { motion, AnimatePresence } from 'framer-motion';
import * as THREE from 'three';
import { sfx } from '../ui/sound';

const DIVE_MS = 4000;
/** debug: ?introfreeze=0.9 freezes the dive at that progress (for screenshots) */
const FREEZE = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('introfreeze') ?? NaN) : NaN;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

// DIP-40 proportions (52.6 × 14.7 mm body, 2.54 mm pitch) in world units (1 unit = 10 mm)
const BODY = { L: 5.26, W: 1.47, H: 0.36 };
const PITCH = 0.254;

function topTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 288;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 288);
  grd.addColorStop(0, '#1b1e25'); grd.addColorStop(1, '#121419');
  g.fillStyle = grd; g.fillRect(0, 0, 1024, 288);
  // subtle mold texture
  for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.02})`; g.fillRect(Math.random() * 1024, Math.random() * 288, 2, 2); }
  // notch + pin-1 dot
  g.fillStyle = '#0b0c10'; g.beginPath(); g.arc(0, 144, 46, -Math.PI / 2, Math.PI / 2); g.fill();
  g.beginPath(); g.arc(70, 232, 14, 0, Math.PI * 2); g.fillStyle = '#0d0f13'; g.fill();
  // markings
  g.fillStyle = '#c9ced8';
  g.font = '700 108px "JetBrains Mono", monospace';
  g.textBaseline = 'middle';
  g.fillText('8086', 360, 118);
  g.font = '500 34px "JetBrains Mono", monospace';
  g.fillStyle = '#8f96a3';
  g.fillText('16-BIT MICROPROCESSOR · 1978', 300, 200);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The die: drawn with exactly the same geometry and labels as the live 2D diagram,
 *  so the end of the dive cross-fades into the real diagram without a jump. */
function dieTexture() {
  const S = 2; // supersample
  const c = document.createElement('canvas');
  c.width = 1000 * S; c.height = 690 * S;
  const g = c.getContext('2d')!;
  g.scale(S, S);
  g.fillStyle = '#0b1220'; g.fillRect(0, 0, 1000, 690);
  // faint silicon traces underneath
  let s = 11;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (let k = 0; k < 700; k++) {
    g.strokeStyle = `rgba(${rnd() > 0.5 ? '56,189,248' : '251,191,36'},${0.03 + rnd() * 0.08})`;
    g.lineWidth = 1;
    let x = rnd() * 1000, y = rnd() * 690;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 3; j++) { if (rnd() > 0.5) x += (rnd() - 0.5) * 120; else y += (rnd() - 0.5) * 90; g.lineTo(x, y); }
    g.stroke();
  }
  const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  // regions (dashed), like the SVG
  g.setLineDash([4, 6]); g.strokeStyle = 'rgba(148,163,184,0.28)'; g.lineWidth = 1;
  rr(260, 20, 724, 284, 16); g.stroke(); rr(260, 336, 724, 344, 16); g.stroke();
  g.setLineDash([]);
  const label = (t: string, x: number, y: number, size: number, col = '#e6edf7', font = 'Cairo') => {
    g.fillStyle = col; g.font = `700 ${size}px "${font}", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y);
  };
  const unit = (x: number, y: number, w: number, h: number, t: string, sub?: string) => {
    rr(x, y, w, h, 10); g.fillStyle = 'rgba(30,41,64,0.85)'; g.fill(); g.strokeStyle = 'rgba(148,163,184,0.35)'; g.lineWidth = 1.2; g.stroke();
    label(t, x + w / 2, y + 18, 15);
    if (sub) label(sub, x + w / 2, y + 34, 10.5, '#8b9bb5');
  };
  unit(16, 60, 150, 180, 'الذاكرة', 'Memory · 1 MB');
  unit(16, 340, 150, 100, 'منافذ I/O', '64K ports');
  unit(282, 196, 110, 84, 'التحكم بالناقل', 'Bus Control');
  unit(890, 360, 80, 110, 'الفك', 'Decoder');
  unit(700, 560, 264, 66, '', 'FLAGS');
  unit(620, 64, 344, 120, '', 'التعليمة الحالية');
  // registers
  const reg = (x: number, y: number, w: number, h: number, n: string) => {
    rr(x, y, w, h, 7); g.fillStyle = 'rgba(12,19,35,0.95)'; g.fill(); g.strokeStyle = 'rgba(148,163,184,0.3)'; g.stroke();
    g.fillStyle = '#8b9bb5'; g.font = '700 13px "JetBrains Mono", monospace'; g.textAlign = 'left'; g.fillText(n, x + 12, y + h / 2 + 1);
  };
  ['CS', 'DS', 'SS', 'ES'].forEach((n, i) => reg(420, 56 + 38 * i, 160, 32, n));
  reg(420, 232, 160, 32, 'IP');
  ['AX', 'BX', 'CX', 'DX'].forEach((n, i) => reg(290, 374 + 50 * i, 200, 36, n));
  ['SP', 'BP', 'SI', 'DI'].forEach((n, i) => reg(520, 374 + 50 * i, 120, 36, n));
  for (let i = 0; i < 6; i++) { rr(640 + i * 50, 236, 44, 44, 8); g.fillStyle = 'rgba(12,19,35,0.95)'; g.fill(); g.strokeStyle = 'rgba(56,189,248,0.35)'; g.stroke(); }
  // Σ and ALU
  g.beginPath(); g.arc(330, 110, 30, 0, Math.PI * 2); g.fillStyle = 'rgba(30,41,64,0.9)'; g.fill(); g.strokeStyle = 'rgba(251,191,36,0.8)'; g.lineWidth = 1.5; g.stroke();
  label('Σ', 330, 112, 28, '#fbbf24');
  g.beginPath(); [[700, 400], [770, 400], [785, 425], [800, 400], [870, 400], [835, 480], [735, 480]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
  g.fillStyle = 'rgba(30,41,64,0.9)'; g.fill(); g.strokeStyle = 'rgba(56,189,248,0.8)'; g.stroke();
  label('ALU', 785, 458, 17, '#e6edf7', 'JetBrains Mono');
  // buses
  [[196, '#fbbf24'], [214, '#38bdf8'], [232, '#f472b6']].forEach(([x, col]) => { g.strokeStyle = col as string; g.globalAlpha = 0.6; g.lineWidth = 2; g.beginPath(); g.moveTo(x as number, 70); g.lineTo(x as number, 440); g.stroke(); });
  g.globalAlpha = 1;
  const grd = g.createLinearGradient(300, 0, 960, 0);
  grd.addColorStop(0, 'rgba(56,189,248,0.05)'); grd.addColorStop(0.5, 'rgba(56,189,248,0.5)'); grd.addColorStop(1, 'rgba(56,189,248,0.05)');
  g.fillStyle = grd; rr(300, 313, 660, 10, 5); g.fill();
  label('BIU · وحدة واجهة الناقل', 880, 44, 15, '#8b9bb5');
  label('EU · وحدة التنفيذ', 900, 666, 15, '#8b9bb5');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function Chip({ phase, start }: { phase: 'idle' | 'dive'; start: React.MutableRefObject<number> }) {
  const group = useRef<THREE.Group>(null);
  const lid = useRef<THREE.MeshStandardMaterial>(null);
  const lidTop = useRef<THREE.MeshStandardMaterial>(null);
  const die = useRef<THREE.MeshBasicMaterial>(null);
  const { camera } = useThree();
  const top = useMemo(topTexture, []);
  const dieTex = useMemo(dieTexture, []);
  const pinMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d7dbe3', metalness: 1, roughness: 0.28 }), []);
  const pins = useMemo(() => {
    const out: { x: number; side: 1 | -1 }[] = [];
    for (let i = 0; i < 20; i++) {
      const x = -((19 * PITCH) / 2) + i * PITCH;
      out.push({ x, side: 1 }, { x, side: -1 });
    }
    return out;
  }, []);
  const rotAtDive = useRef(0);

  useFrame((state, dt) => {
    const g = group.current!;
    if (phase === 'idle') {
      g.rotation.y += dt * 0.25;
      g.position.y = Math.sin(state.clock.elapsedTime * 0.8) * 0.04;
      g.scale.setScalar(1);
      camera.position.set(0, 3.6, 8.8);
      camera.lookAt(0, -1.1, 0);
      rotAtDive.current = g.rotation.y;
      return;
    }
    const t = Number.isNaN(FREEZE) ? clamp01((performance.now() - start.current) / DIVE_MS) : FREEZE;
    // 1) align chip to face the camera from above
    const a = ease(seg(t, 0, 0.35));
    const targetRot = Math.round(rotAtDive.current / (Math.PI * 2)) * Math.PI * 2;
    g.rotation.y = THREE.MathUtils.lerp(rotAtDive.current, targetRot, a);
    g.position.y = THREE.MathUtils.lerp(g.position.y, 0, a);
    // 2) camera descends from the front to straight above, then dives in
    const b = ease(seg(t, 0.15, 0.6));
    const c = ease(seg(t, 0.55, 0.95));
    const from = new THREE.Vector3(0, 3.6, 8.8);
    const above = new THREE.Vector3(0, 2.4, 0.01);
    const inside = new THREE.Vector3(0, 0.52, 0.001);
    g.scale.setScalar(1 + 2.5 * c);
    const p = from.clone().lerp(above, b).lerp(inside, c);
    camera.position.copy(p);
    camera.lookAt(0, 0, 0);
    // 3) lid becomes glass, die lights up
    const fade = seg(t, 0.45, 0.75);
    if (lid.current) lid.current.opacity = 1 - fade;
    if (lidTop.current) lidTop.current.opacity = 1 - fade;
    if (die.current) die.current.color.setScalar(0.3 + seg(t, 0.5, 0.9) * 0.7);
  });

  return (
    <group ref={group}>
      {/* body */}
      <mesh castShadow>
        <boxGeometry args={[BODY.L, BODY.H, BODY.W]} />
        <meshStandardMaterial ref={lid} color="#17191f" roughness={0.55} metalness={0.15} transparent />
      </mesh>
      {/* top face with markings */}
      <mesh position={[0, BODY.H / 2 + 0.001, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[BODY.L, BODY.W]} />
        <meshStandardMaterial ref={lidTop} map={top} roughness={0.6} transparent />
      </mesh>
      {/* die inside (revealed during the dive) */}
      <mesh position={[0, 0.02, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[0.129, 0.089]} />
        <meshBasicMaterial ref={die} map={dieTex} toneMapped={false} />
      </mesh>
      {/* 40 pins: shoulder + leg */}
      {pins.map((p, i) => (
        <group key={i} position={[p.x, -0.02, p.side * (BODY.W / 2)]}>
          <mesh material={pinMat} position={[0, 0, p.side * 0.07]}>
            <boxGeometry args={[0.1, 0.05, 0.14]} />
          </mesh>
          <mesh material={pinMat} position={[0, -0.2, p.side * 0.14]}>
            <boxGeometry args={[0.05, 0.4, 0.04]} />
          </mesh>
          <mesh material={pinMat} position={[0, -0.06, p.side * 0.14]}>
            <boxGeometry args={[0.11, 0.12, 0.04]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export default function Intro({ onDone }: { onDone: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'dive' | 'out'>(Number.isNaN(FREEZE) ? 'idle' : 'dive');
  const start = useRef(0);
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  const finish = () => { setPhase('out'); setTimeout(onDone, 500); };
  const enter = () => {
    if (phase !== 'idle') return;
    if (reduced) { finish(); return; }
    sfx.play('whoosh');
    start.current = performance.now();
    setPhase('dive');
    setTimeout(() => { sfx.play('success'); finish(); }, DIVE_MS - 300);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enter(); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  return (
    <AnimatePresence>
      {phase !== 'out' && (
        <motion.div className="intro" key="intro" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.5 } }}>
          <Canvas dpr={[1, 1.75]} camera={{ position: [0, 2.6, 5.6], fov: 38, near: 0.01 }} gl={{ antialias: true }}>
            <color attach="background" args={['#070c16']} />
            <ambientLight intensity={0.8} />
            <spotLight position={[4, 6, 4]} angle={0.5} penumbra={0.8} intensity={60} castShadow />
            <spotLight position={[-5, 3, -3]} angle={0.6} penumbra={1} intensity={25} color="#38bdf8" />
            <pointLight position={[0, 2, -4]} intensity={6} color="#818cf8" />
            <Chip phase={phase === 'dive' ? 'dive' : 'idle'} start={start} />
            <mesh rotation-x={-Math.PI / 2} position={[0, -0.45, 0]} receiveShadow>
              <circleGeometry args={[9, 64]} />
              <meshStandardMaterial color="#0a1222" roughness={0.35} metalness={0.4} />
            </mesh>
          </Canvas>
          <AnimatePresence>
            {phase === 'idle' && (
              <motion.div className="intro-ui" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
                <p className="intro-kicker">Intel 8086 · 1978 · 29,000 ترانزستور</p>
                <h1>مختبر 8086 حي</h1>
                <p className="intro-sub">ادخل إلى داخل المعالج وشاهد كل تعليمة تمر عبر الوحدات، بتًا بتًا.</p>
                <button className="btn primary intro-enter" onClick={enter} autoFocus>ادخل</button>
              </motion.div>
            )}
          </AnimatePresence>
          {phase === 'dive' && <motion.div className="intro-flash" initial={{ opacity: 0 }} animate={{ opacity: [0, 0, 0.35, 0] }} transition={{ duration: DIVE_MS / 1000, times: [0, 0.62, 0.8, 1] }} />}
          <button className="intro-skip" onClick={finish}>تخطي ←</button>
          {phase === 'idle' && <p className="intro-credit">صنع بواسطة <b>فاكر</b></p>}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
