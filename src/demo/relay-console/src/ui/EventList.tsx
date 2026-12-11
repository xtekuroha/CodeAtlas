import { useSyncExternalStore } from 'react';

import type { Relay } from '../core/relay';
import { formatTime } from '../utils/time';

export function EventList({ relay }: { relay: Relay }) {
    const events = useSyncExternalStore(relay.subscribe, relay.snapshot);

    return (
        <ol>
            {events.map((event, index) => (
                <li key={index}>
                    <time>{formatTime(event.time)}</time> {event.text}
                </li>
            ))}
        </ol>
    );
}
