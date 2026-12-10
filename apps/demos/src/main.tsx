import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import '@cobalt-grid/web-components';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
