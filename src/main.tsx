import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { applyTheme, watchSystemTheme } from './lib/theme';
import {
  forceRefreshIfBuildChanged,
  registerServiceWorker,
} from './registerServiceWorker';

applyTheme();
watchSystemTheme();

void (async () => {
  const refreshing = await forceRefreshIfBuildChanged();
  if (refreshing) return;

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );

  registerServiceWorker();
})();
