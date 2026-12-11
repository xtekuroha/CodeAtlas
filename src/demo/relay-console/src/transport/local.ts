import type { Transport } from '@/types/events';

export function localTransport(): Transport {
    let receive = (_message: string) => {};

    return {
        send: (message) => receive(message),
        listen: (accept) => {
            receive = accept;
        },
    };
}
