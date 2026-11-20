import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';
import './monetix-theme.css';
import './mobile.css';
import './monetix-auth.css';
import './header-layout.css';
import './qtone-brand.css';
import './brand-surfaces.css';
import { initializePwa } from './pwa';
import { isMonetixBrand } from './lib/platform-brand';

document.documentElement.dataset.platform = isMonetixBrand ? 'monetix' : 'qtone';
document.documentElement.classList.add('dark');

initializePwa(isMonetixBrand ? 'monetix' : 'qtone', { rootShell: false, basePath: import.meta.env.BASE_URL });

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
