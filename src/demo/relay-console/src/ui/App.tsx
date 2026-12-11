import type { Relay } from '@/core/relay';

import { Composer } from './Composer';
import { EventList } from './EventList';

export function App({ relay }: { relay: Relay }) {
    return (
        <main>
            <Composer relay={relay} />
            <EventList relay={relay} />
        </main>
    );
}
