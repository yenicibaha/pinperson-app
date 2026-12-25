import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadMapLib } from './lib/maps';
import { initPortal } from './lib/portal';
import { countLink } from './lib/visit';
import './styles.css';

void initPortal();
countLink();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Fetch the map engine while the player is still choosing, so the first round starts with a map.
setTimeout(() => { loadMapLib().catch(() => {}); }, 1500);
