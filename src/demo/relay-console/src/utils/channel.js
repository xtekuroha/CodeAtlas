export function channelName(name) {
    return typeof name === 'string' && name.trim() ? name.trim().toLowerCase() : 'general';
}
