import type { RelayEvent, Transport } from '@/types/events';
import { channelName } from '@/utils/channel';

import { decode } from './codec';
import { createStore } from './store';

export function createRelay(transport: Transport) {
    const store = createStore();

    transport.listen((raw) => {
        const event = decode(raw);

        if (event) {
            store.append(event);
        }
    });

    return {
        ...store,
        publish(event: RelayEvent) {
            transport.send(JSON.stringify({ ...event, channel: channelName(event.channel) }));
        },
    };
}

export type Relay = ReturnType<typeof createRelay>;
