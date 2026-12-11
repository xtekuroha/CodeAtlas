import type { LoadedProject, ProviderProgress } from './shared';

export { loadFolder } from './folder';
export { listBranches, loadGitHub } from './github';
export type { LoadedProject, ProviderProgress, RepoMeta } from './shared';

export async function loadZip(
    file: File,
    signal: AbortSignal,
    progress: ProviderProgress,
): Promise<LoadedProject> {
    signal.throwIfAborted();

    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module' });

        function stop() {
            worker.terminate();
            signal.removeEventListener('abort', abort);
        }

        function abort() {
            stop();
            reject(signal.reason);
        }

        signal.addEventListener('abort', abort, { once: true });
        type Reply =
            | { type: 'progress'; stage: 'structure' | 'download'; done: number; total: number }
            | { type: 'done'; project: LoadedProject }
            | { type: 'error'; message: string };
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
            if (data.type === 'progress') {
                progress(data.stage, data.done, data.total);

                return;
            }

            stop();
            if (data.type === 'done') {
                resolve(data.project);
            } else {
                reject(new Error(data.message));
            }
        };

        worker.onerror = () => {
            stop();
            reject(new Error('Could not read the ZIP archive.'));
        };

        worker.postMessage(file);
    });
}
