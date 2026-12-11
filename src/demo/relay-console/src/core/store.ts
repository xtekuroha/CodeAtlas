import type { RelayEvent } from '@/types/events';

import { limitHistory } from './history';

export function createStore() {
    let events: RelayEvent[] = [];
    const listeners = new Set<() => void>();

    return {
        snapshot: () => events,
        append(event: RelayEvent) {
            events = limitHistory([...events, event]);
            listeners.forEach((listener) => listener());
        },
        subscribe(listener: () => void) {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
    };
}
