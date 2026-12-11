import { unzipSync } from 'fflate';

import {
    checkBudget,
    decodeSource,
    ensureSource,
    fingerprint,
    ignoredPath,
    isSource,
    limits,
    type LoadedProject,
    type ProviderProgress,
    safePath,
} from './shared';

interface ArchiveEntry {
    size: number;
    originalName: string;
}
interface ExtractedSources {
    sources: Record<string, string>;
    skipped: number;
}

export function extractSources(
    data: Uint8Array,
    archiveName: string,
    progress: ProviderProgress,
): ExtractedSources {
    if (data.length > limits.archiveBytes) {
        throw new Error('ZIP files must be 48 MiB or smaller.');
    }

    const entries = new Map<string, ArchiveEntry>();
    const roots = new Set<string>();
    let entryCount = 0;
    let skipped = 0;
    let sourceBytes = 0;

    // Inspect the central directory and enforce the total budget before inflating any content.
    unzipSync(data, {
        filter(entry) {
            entryCount++;
            if (entryCount > limits.archiveEntries) {
                throw new Error('The ZIP contains more than 50,000 entries.');
            }

            const clean = entry.name.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');

            if ((!clean || clean === '.') && entry.name.endsWith('/')) {
                return false;
            }

            const path = clean.replace(/\/$/, '');

            if (!safePath(path)) {
                throw new Error('The ZIP contains an unsafe or unsupported file path.');
            }

            if (clean.endsWith('/') || ignoredPath(path) || entry.attrs >>> 28 === 10) {
                return false;
            }

            roots.add(path.includes('/') ? path.split('/')[0] : '');
            if (!isSource(path)) {
                return false;
            }

            if (entries.has(path)) {
                throw new Error('The ZIP contains duplicate file paths.');
            }

            if (entry.compression === 0 && entry.originalSize !== entry.size) {
                throw new Error('Invalid ZIP entry size.');
            }

            if (entry.originalSize > limits.fileBytes) {
                skipped++;

                return false;
            }

            entries.set(path, { size: entry.originalSize, originalName: entry.name });
            sourceBytes += entry.originalSize;
            checkBudget(entries.size, sourceBytes);

            return false;
        },
    });
    const [top] = roots;
    const rootMarkers = [
        'package.json',
        'tsconfig.json',
        'pyproject.toml',
        'Cargo.toml',
        'go.mod',
        'composer.json',
        'pom.xml',
        'README.md',
    ];
    const wrapped =
        roots.size === 1 &&
        top &&
        (top === archiveName || rootMarkers.some((marker) => entries.has(top + '/' + marker)));
    const prefix = wrapped ? top + '/' : '';
    const originals = new Map(
        [...entries].map(([path, entry]) => [
            entry.originalName,
            { path: path.slice(prefix.length), size: entry.size },
        ]),
    );
    const sources: Record<string, string> = Object.create(null);

    progress('download', 0, entries.size);
    const contents = unzipSync(data, { filter: (entry) => originals.has(entry.name) });
    let processed = 0;

    for (const [name, bytes] of Object.entries(contents)) {
        const entry = originals.get(name)!;

        if (bytes.length !== entry.size) {
            throw new Error('Invalid ZIP entry length.');
        }

        const text = decodeSource(bytes);

        if (text === undefined) {
            skipped++;
        } else {
            sources[entry.path] = text;
        }

        processed++;
        if (processed % 20 === 0 || processed === entries.size) {
            progress('download', processed, entries.size);
        }
    }

    ensureSource(sources);

    return { sources, skipped };
}

export async function readArchive(file: File, progress: ProviderProgress): Promise<LoadedProject> {
    if (file.size > limits.archiveBytes) {
        throw new Error('ZIP files must be 48 MiB or smaller.');
    }

    progress('structure', 0, 0);
    const bytes = await file.arrayBuffer();
    const name = file.name.replace(/\.zip$/i, '') || 'Local project';
    const { sources, skipped } = extractSources(new Uint8Array(bytes), name, progress);
    const sha = await fingerprint(bytes);

    return { sources, meta: { name, branch: 'local', sha, skipped } };
}
