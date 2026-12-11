import type { RelayEvent } from '@/types/events';

export function limitHistory(events: RelayEvent[], limit = 80) {
    return events.slice(-limit);
}
