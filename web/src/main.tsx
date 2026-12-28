import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ToastProvider } from './components/ToastHost';
import '@fontsource-variable/ibm-plex-sans';
import './globals.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Missing #root element');

createRoot(rootElement).render(
  <StrictMode>
    {/* Toasts sit above the shell so status feedback never re-renders it. */}
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
