import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '@xterm/xterm/css/xterm.css';
import 'katex/dist/katex.min.css';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './styles.css';
createRoot(document.getElementById('root')!).render(<App />);
