<div align="center">

# مختبر 8086 حي · 8086 Live Lab

**ادخل إلى داخل المعالج 8086 وشاهد كل تعليمة تمر عبر الوحدات، بتًا بتًا.**
<br>
**Step inside the Intel 8086 and watch every instruction travel through the CPU, bit by bit.**
<br><br>

**▶️ جرّبه مباشرة · Live demo: [fakersoft.github.io/8086-live-lab](https://fakersoft.github.io/8086-live-lab/)**

![مختبر 8086 حي](docs/screenshots/desktop.png)

</div>

---

## عن المطوّر · About the developer

**فاكر (Faker)**: صاحب المشروع ومطوّره.

فكرة المشروع وتوجيهه واختباره: فاكر، وبُني بمساعدة أدوات الذكاء الاصطناعي.
<br>
*Idea, direction and testing by Faker. Built with the help of AI tools.*

---

## العربية

### ما هو المشروع؟
«مختبر 8086 حي» تطبيق ويب تفاعلي يحاكي معالج Intel 8086 من الداخل، لتعليم طلاب علوم الحاسوب مادة المعالجات ولغة التجميع. يعمل بالكامل في المتصفح، بدون خادم، على الكمبيوتر والجوال.

### المزايا
- **محاكي دقيق:** مجمّع حقيقي يحوّل الكود إلى بايتات 8086 (opcode و ModR/M)، وذاكرة 1MB بالمقاطع، والفلاكات الستة بدقة تامة، بما فيها حالة «غير معرّف» بعد MUL و DIV، ومنافذ I/O.
- **رسائل خطأ بالعربية:** كل صيغة ممنوعة تُرفض برسالة تشرح السبب، مثل `PUSH BL` و `MOV [BX],[SI]` و `IN BL,60H`.
- **رحلة كل تعليمة:** الجلب، ثم الفك، ثم حساب العنوان، ثم القراءة، ثم التنفيذ في الـ ALU، ثم الكتابة، ثم الفلاكات، ثم IP، على مخطط حي تضيء مساراته.
- **مجهر البتات:** الجمع والطرح بتًا بتًا، وكل فلاك يولد من مكانه.
- **آلة الزمن:** شريط تسحبه للأمام والخلف، مع مقارنة أي خطوتين.
- **وضع ثلاثي الأبعاد** و **غوص سينمائي** داخل الشريحة.
- **Little Endian حي**، و **المكدس كبرج**.
- **أوضاع التعلّم:** الاستكشاف، و«توقّع أولًا»، والدروس، والامتحان، والمقارنة.
- **وضع العرض للبروجكتر:** مؤشر ليزر، وثيم فاتح، واختصارات كيبورد.
- **المشاركة برابط**، و **تسجيل التنفيذ فيديو**، و **القراءة الصوتية بالعربية**.
- 40 مثالًا من المحاضرات، و 329 اختبارًا آليًا.

| مجهر البتات | الوضع ثلاثي الأبعاد |
|---|---|
| ![مجهر البتات](docs/screenshots/microscope.png) | ![ثلاثي الأبعاد](docs/screenshots/3d.png) |
| **توقّع أولًا** | **الجوال** |
| ![توقع أولًا](docs/screenshots/predict.png) | <img src="docs/screenshots/mobile.png" width="260" alt="الجوال"> |

### كيف أشغّله على جهازي؟
1. ثبّت [Node.js](https://nodejs.org) (الإصدار 20 أو أحدث).
2. في مجلد المشروع:
   ```bash
   npm install
   npm run dev
   ```
3. افتح الرابط الذي يظهر (عادة `http://localhost:5173`).

**أوامر أخرى:**
- `npm test`: يشغّل كل الاختبارات.
- `npm run build`: يبني نسخة النشر في مجلد `dist`.
- `npm run dev:lan`: يتيح فتحه من جوال على نفس شبكة الواي فاي.

### اختصارات الكيبورد
| المفتاح | الوظيفة |
|---|---|
| المسافة أو ← | الخطوة التالية |
| → | خطوة للخلف |
| S | المرحلة التالية |
| P | تشغيل أو إيقاف |
| D | 2D و 3D |
| M | مجهر البتات |
| F | وضع العرض |
| L | الليزر |
| T | الثيم |

---

## English

### What is it?
**8086 Live Lab** is an interactive web app that simulates the Intel 8086 from the inside, for teaching microprocessors and assembly language to computer-science students. It runs entirely in the browser, with no server, on desktop and mobile. The interface is in Arabic (RTL); code and technical terms are in English.

### Features
- **Accurate simulator:** a real assembler that emits genuine 8086 machine code (opcode and ModR/M), 1 MB segmented memory, all six status flags including the *undefined* state after MUL and DIV, and I/O ports.
- **Clear errors:** every illegal form is rejected with an Arabic explanation of why.
- **Instruction journey:** fetch, decode, address calculation, bus read, ALU, write-back, flags and IP, on a live architecture diagram.
- **Bit microscope:** ripple-carry add and subtract, with every flag shown where it is born.
- **Time machine:** a scrubbable timeline, plus a side-by-side comparison of any two steps.
- **3D mode** and a **cinematic dive** into the chip.
- **Live little-endian** view and the **stack as a tower**.
- **Learning modes:** explore, predict-first, guided lessons, exam and compare.
- **Presentation mode:** laser pointer, light theme and keyboard shortcuts.
- **Share by link**, **record as WebM**, and **Arabic narration**.
- 40 lecture examples and 329 automated tests.

### Run locally
```bash
npm install
npm run dev      # development server
npm test         # all tests (Vitest)
npm run build    # production build in dist/
```

### Tech
React, TypeScript, Vite, Framer Motion, SVG, React Three Fiber (Three.js), CodeMirror 6 and Vitest.

---

## المصادر · Sources

- أمثلة تعليمية على معالج 8086.
  <br>*Teaching examples for the 8086 processor.*
- سلوك التعليمات والفلاكات وفق توثيق Intel: *The 8086 Family User’s Manual* (1979).

## الترخيص · License

[MIT](LICENSE) © 2026 فاكر (Faker)
