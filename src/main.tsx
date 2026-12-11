import './workspace/styles.css';

import { createRoot } from 'react-dom/client';

import App from './workspace/App';

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        void navigator.serviceWorker
            .register(import.meta.env.BASE_URL + 'service-worker.js')
            .catch(() => {
                // Browsers that deny persistent storage can still use the online or local HTTP app.
            });
    });
}
