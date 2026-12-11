const clock = new Intl.DateTimeFormat('en', { timeStyle: 'medium' });

export function formatTime(timestamp: number) {
    return clock.format(timestamp);
}
