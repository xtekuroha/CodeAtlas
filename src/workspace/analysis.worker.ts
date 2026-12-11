import { analyzeProject } from '../core/project';
import type { SourceMap } from '../core/types';

self.onmessage = async ({ data }: MessageEvent<SourceMap>) => {
    try {
        let last = 0;
        const analysis = await analyzeProject(data, (stage, done, total) => {
            const now = performance.now();

            if (done === 0 || done === total || now - last > 80) {
                self.postMessage({ type: 'progress', stage, done, total });
                last = now;
            }
        });

        self.postMessage({ type: 'result', analysis });
    } catch (error) {
        self.postMessage({
            type: 'error',
            message: error instanceof Error ? error.message : String(error),
        });
    }
};
