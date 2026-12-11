import { useCallback, useEffect, useRef, useState } from 'react';

import type { Analysis } from '../core/types';
import { type LoadedProject, loadFolder, loadGitHub, loadZip } from '../providers';
import { readCache, type RecentProject, writeCache } from '../storage/cache';

export type Request =
    | { kind: 'demo'; sample?: 'codeatlas' | 'relay' }
    | { kind: 'github'; url: string; branch: string }
    | { kind: 'recent'; entry: RecentProject }
    | { kind: 'folder'; files: File[]; remember: boolean }
    | { kind: 'zip'; file: File; remember?: boolean };
export type Stage = 'structure' | 'download' | 'parse' | 'resolve' | 'graph';
export interface Progress {
    stage: Stage;
    done: number;
    total: number;
}
export interface Snapshot {
    project: LoadedProject;
    analysis: Analysis;
    kind: 'demo' | 'github' | 'folder' | 'zip';
    cached: boolean;
    loadMs: number;
}
export const stageLabels: Record<Stage, string> = {
    structure: 'Reading project structure',
    download: 'Loading source files',
    parse: 'Parsing source files',
    resolve: 'Resolving dependencies',
    graph: 'Building dependency graph',
};
type WorkerMessage =
    | ({ type: 'progress' } & Progress)
    | { type: 'result'; analysis: Analysis }
    | { type: 'error'; message: string };

function analyzeInWorker(
    project: LoadedProject,
    signal: AbortSignal,
    progress: (value: Progress) => void,
): Promise<Analysis> {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });

        function cleanup(): void {
            worker.terminate();
            signal.removeEventListener('abort', abort);
        }

        function abort(): void {
            cleanup();
            reject(signal.reason);
        }

        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = (event) => {
            cleanup();
            reject(new Error(event.message || 'Analysis worker could not start.'));
        };

        worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
            if (data.type === 'progress') {
                progress(data);

                return;
            }

            cleanup();
            if (data.type === 'result') {
                resolve(data.analysis);
            } else {
                reject(new Error(data.message));
            }
        };

        progress({ stage: 'parse', done: 0, total: 0 });
        worker.postMessage(project.sources);
    });
}

export interface ProjectSession {
    snapshot: Snapshot | null;
    progress: Progress | null;
    error: string;
    open: (request: Request) => Promise<boolean>;
    cancel: () => void;
    clearError: () => void;
}
export function useProject(): ProjectSession {
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const [progress, setProgress] = useState<Progress | null>(null);
    const [error, setError] = useState('');
    const active = useRef<AbortController | null>(null);

    useEffect(() => () => active.current?.abort(), []);
    const open = useCallback(async (request: Request): Promise<boolean> => {
        active.current?.abort();
        const controller = new AbortController();
        const { signal } = controller;

        active.current = controller;
        setError('');
        const report = (stage: Stage, done: number, total: number): void => {
            if (!signal.aborted) {
                setProgress({ stage, done, total });
            }
        };

        report('structure', 0, 0);
        const start = performance.now();

        try {
            let cached: Analysis | undefined;
            let project: LoadedProject;
            let kind: Snapshot['kind'];

            switch (request.kind) {
                case 'demo': {
                    const { getDemoProject } = await import('../demo');

                    project = getDemoProject(request.sample);
                    kind = 'demo';
                    break;
                }

                case 'recent': {
                    const entry = await readCache(request.entry.meta);

                    if (!entry) {
                        throw new Error(
                            'This snapshot is no longer in browser storage. Open the project again.',
                        );
                    }

                    project = entry.project;
                    cached = entry.analysis;
                    kind = request.entry.kind;
                    break;
                }

                case 'zip':
                    project = await loadZip(request.file, signal, report);
                    kind = 'zip';
                    break;
                case 'folder':
                    project = await loadFolder(request.files, signal, report);
                    kind = 'folder';
                    break;
                case 'github':
                    project = await loadGitHub(
                        request.url,
                        request.branch,
                        signal,
                        report,
                        async (meta) => {
                            const hit = await readCache(meta);

                            cached = hit?.analysis;

                            return hit?.project;
                        },
                    );
                    kind = 'github';
                    break;
            }

            signal.throwIfAborted();
            const loadMs = performance.now() - start;
            const analysis =
                cached ??
                (await analyzeInWorker(project, signal, (step) =>
                    report(step.stage, step.done, step.total),
                ));

            signal.throwIfAborted();
            if (!analysis.files.length) {
                throw new Error('No supported source or text files were found.');
            }

            setSnapshot({ project, analysis, kind, cached: Boolean(cached), loadMs });
            if (
                kind !== 'demo' &&
                (request.kind === 'github' || ('remember' in request && request.remember))
            ) {
                await writeCache(project, analysis, kind);
            }

            return !signal.aborted;
        } catch (failure) {
            if (!signal.aborted) {
                setError(failure instanceof Error ? failure.message : String(failure));
            }

            return false;
        } finally {
            if (active.current === controller) {
                active.current = null;
                setProgress(null);
            }
        }
    }, []);

    return {
        snapshot,
        progress,
        error,
        open,
        clearError: () => setError(''),
        cancel: () => active.current?.abort(),
    };
}
