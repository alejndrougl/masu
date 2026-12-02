import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Taller } from './Taller';
import './taller.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Taller />
  </StrictMode>,
);

// Funciona sin conexión una vez abierto (iPad en la pantalla de inicio).
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('./taller-sw.js').catch(() => {});
