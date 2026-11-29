// 2D / 3D / lab-bench view switch (shared by the diagram toolbar and the bench).
import { lab, useLab } from './store';

export function ViewSwitch() {
  const L = useLab();
  const v = L.bench ? 'bench' : L.view3d ? '3d' : '2d';
  const opts: { id: typeof v; label: string; title: string; go: () => void }[] = [
    { id: '2d', label: '2D', title: 'مخطط ثنائي الأبعاد (D)', go: () => lab.setView3d(false) },
    { id: '3d', label: '3D', title: 'مجسّم ثلاثي الأبعاد (D)', go: () => lab.setView3d(true) },
    { id: 'bench', label: 'الطاولة', title: 'طاولة المختبر ومحلل الإشارات (B)', go: () => lab.setBench(true) },
  ];
  return (
    <div className="seg view-switch" role="radiogroup" aria-label="طريقة العرض">
      {opts.map((o) => (
        <button key={o.id} role="radio" aria-checked={v === o.id} className={`${v === o.id ? 'on' : ''} ${o.id === 'bench' ? 'ar' : ''}`} onClick={o.go} title={o.title}>{o.label}</button>
      ))}
    </div>
  );
}
