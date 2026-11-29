// «حول»: about the project, credits, sources, keyboard shortcuts.
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';

const KEYS: [string, string][] = [
  ['المسافة / ←', 'الخطوة التالية'],
  ['→', 'خطوة للخلف'],
  ['S', 'المرحلة التالية داخل التعليمة'],
  ['P', 'تشغيل / إيقاف'],
  ['R', 'إعادة'],
  ['D', 'تبديل 2D و 3D'],
  ['M', 'مجهر البتات'],
  ['F', 'وضع العرض'],
  ['L', 'مؤشر الليزر'],
  ['T', 'ثيم فاتح أو داكن'],
];

export function About({ onClose }: { onClose: () => void }) {
  return createPortal(
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="modal about sheet" role="dialog" aria-label="حول" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 16, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>حول مختبر 8086 حي</h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>
        <p className="about-lead">
          محاكي تفاعلي لمعالج Intel 8086 من الداخل، لطلاب علوم الحاسوب. فيه مجمّع حقيقي يحوّل الكود إلى بايتات 8086، ومخطط حي للمعمارية، ومجهر للبتات، وآلة زمن، وأوضاع للتعلّم والامتحان.
        </p>

        <section className="about-sec credit">
          <h3>المطوّر</h3>
          <p className="made-by">صنع بواسطة <b>فاكر</b> <span className="mono">(Faker)</span></p>
          <p className="muted">فكرة المشروع وتوجيهه واختباره: فاكر، وبُني بمساعدة أدوات الذكاء الاصطناعي.</p>
          <p className="muted" dir="ltr" lang="en">Idea, direction and testing by Faker. Built with the help of AI tools.</p>
        </section>

        <section className="about-sec">
          <h3>المصادر</h3>
          <ul>
            <li>أمثلة تعليمية على معالج 8086.</li>
            <li>سلوك التعليمات والفلاكات وفق توثيق Intel للمعالج 8086 (The 8086 Family User’s Manual، 1979).</li>
          </ul>
        </section>

        <section className="about-sec">
          <h3>اختصارات الكيبورد</h3>
          <div className="about-keys">
            {KEYS.map(([k, d]) => <div key={k}><kbd className="mono">{k}</kbd><span>{d}</span></div>)}
          </div>
        </section>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
