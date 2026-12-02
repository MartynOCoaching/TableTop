import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { StandaloneEmulatorPage } from './components/StandaloneEmulatorPage';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW() {
      // Kiosk service worker registered for /emulator
    },
  });
}

createRoot(document.getElementById('root')!).render(<StandaloneEmulatorPage />);
