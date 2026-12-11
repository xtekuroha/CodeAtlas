import { readArchive } from './archive';

self.onmessage = async (event: MessageEvent<File>) => {
    try {
        const project = await readArchive(event.data, (stage, done, total) =>
            self.postMessage({ type: 'progress', stage, done, total }),
        );

        self.postMessage({ type: 'done', project });
    } catch (error) {
        self.postMessage({
            type: 'error',
            message: error instanceof Error ? error.message : 'Invalid ZIP file.',
        });
    }
};
