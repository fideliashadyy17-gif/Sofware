import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '@xterm/xterm/css/xterm.css';
import 'katex/dist/katex.min.css';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { MINI, PHONE } from './bridge';
import { Mini } from './mini';
import './styles.css';
// Dernier thème connu, appliqué avant le premier affichage pour éviter un éclair de couleur.
try { document.documentElement.dataset.theme = localStorage.getItem('theme') || 'cahier'; } catch { /* sans gravité */ }
createRoot(document.getElementById('root')!).render(MINI ? <Mini /> : <App />);
if (PHONE) document.documentElement.classList.add('phone');
if (MINI) document.documentElement.classList.add('is-mini');
