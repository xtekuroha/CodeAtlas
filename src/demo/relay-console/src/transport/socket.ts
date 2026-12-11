import type { Transport } from '@/types/events';

export function socketTransport(url: string): Transport {
    const socket = new WebSocket(url);

    return {
        send: (message) => socket.send(message),
        listen: (accept) => {
            socket.onmessage = (event) => accept(event.data);
        },
    };
}
