import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles.css';
import './features.css';
import './phase4.css';
import './bench/bench.css';
import App from './App';
import { lab } from './ui/store';
import { sourceFromUrl } from './ui/share';

document.documentElement.dataset.theme = lab.theme;
const shared = sourceFromUrl();
if (shared) lab.setSource(shared); else lab.loadExample('l3-modes');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// fade out the static loading screen once fonts are ready
document.fonts.ready.then(() => {
  const el = document.getElementById('boot');
  if (!el) return;
  el.classList.add('done');
  setTimeout(() => el.remove(), 700);
});
