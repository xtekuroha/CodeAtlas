import { useState } from 'react';

import type { Relay } from '@/core/relay';

export function Composer({ relay }: { relay: Relay }) {
    const [text, setText] = useState('');

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                if (!text.trim()) {
                    return;
                }

                relay.publish({ text, time: Date.now(), channel: 'general' });
                setText('');
            }}
        >
            <input value={text} onChange={(event) => setText(event.target.value)} />
            <button>Send</button>
        </form>
    );
}
