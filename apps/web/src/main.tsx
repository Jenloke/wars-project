import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { DEV_TOOLS } from './devTools';
import './styles.css';
import { startFavicon } from './ui/favicon';
import { startMotion } from './ui/motion';
import { startTheme } from './ui/theme';

// Before the first render, so the page never flashes in the other theme.
startTheme();
startMotion();
startFavicon();

// `?devmap=showcase` opens a developer map instead of the main menu. Imported
// only where developer tools are built in, so other builds leave it out.
if (DEV_TOOLS) {
  const { openDevMapFromUrl } = await import('./session/devMap');
  openDevMapFromUrl(window.location.search);
}

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
