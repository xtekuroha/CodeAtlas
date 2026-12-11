import type { RelayEvent } from '../types/events';
import { channelName } from '../utils/channel';

export function decode(raw: string): RelayEvent | undefined {
    try {
        const event = JSON.parse(raw);

        if (typeof event.text !== 'string' || typeof event.time !== 'number') {
            return;
        }

        return { text: event.text, time: event.time, channel: channelName(event.channel) };
    } catch {
        return undefined;
    }
}
