import * as React from 'react';
import * as ReactDOM from 'react-dom/client';
// The design-system bundle expects React on window and reads it lazily.
(window as any).React = React;
(window as any).ReactDOM = ReactDOM;
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import '@fontsource/jetbrains-mono/500.css';
import './index.css';

async function boot() {
  // The player page is a bare full-screen page: no sign-in, no design-system bundle, nothing to slow down a small device.
  if (/^\/player\/?$/.test(location.pathname)) {
    const { PlayerPage } = await import('./player/Player');
    ReactDOM.createRoot(document.getElementById('root')!).render(<PlayerPage />);
    return;
  }
  await import('./ds/bundle.js?raw').then(({ default: code }) => {
    // Evaluate as a classic script so it attaches window.ChurchScreens exactly as in the mockups.
    const el = document.createElement('script');
    el.textContent = code;
    document.head.appendChild(el);
  });
  const { App } = await import('./App');
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
}
boot();
