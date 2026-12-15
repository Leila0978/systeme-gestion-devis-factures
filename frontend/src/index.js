import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/500.css';
import '@fontsource/noto-sans/600.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/barlow-condensed/700.css';
import './styles/index.css';
import './styles/theme.css';
import App from './App';
import { themeActuel, appliquerTheme } from './utils/theme';

// Mode jour / nuit appliqué avant le premier affichage (pas de flash blanc)
appliquerTheme(themeActuel());

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
