import { createRoot } from 'react-dom/client';

import { createRelay } from './core/relay';
import { localTransport } from './transport/local';
import { App } from './ui/App';

const relay = createRelay(localTransport());
const mount = document.getElementById('root');

if (mount) {
    createRoot(mount).render(<App relay={relay} />);
}
