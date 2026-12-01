import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { startFavicon } from './ui/favicon';
import { startTheme } from './ui/theme';

// Before the first render, so the page never flashes in the other theme.
startTheme();
startFavicon();

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
