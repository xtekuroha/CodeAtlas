export interface RelayEvent {
    text: string;
    time: number;
    channel: string;
}

export interface Transport {
    send(message: string): void;
    listen(accept: (message: string) => void): void;
}
