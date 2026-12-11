import { languageForPath } from '../core/languages';
import { relevant } from '../core/paths';

export interface RepoMeta {
    name: string;
    branch: string;
    sha: string;
    url?: string;
    skipped?: number;
}
export interface LoadedProject {
    meta: RepoMeta;
    sources: Record<string, string>;
}
export type ProviderProgress = (stage: 'structure' | 'download', done: number, total: number) => void;
export const limits = {
    fileBytes: 512 * 1024,
    sourceBytes: 16 * 1024 * 1024,
    files: 1500,
    archiveBytes: 48 * 1024 * 1024,
    archiveEntries: 50_000,
    parallel: 6,
} as const;

export function ignoredPath(path: string): boolean {
    if (path.endsWith('compile_commands.json') && relevant(path.replace(/(^|\/)build\//g, '$1'))) {
        return false;
    }

    return (
        !relevant(path) ||
        /(?:^|\/)(?:\.env(?:\..*)?|id_rsa|id_ed25519|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/i.test(
            path,
        )
    );
}

export function safePath(path: string): boolean {
    if (!path || path.includes('\\') || /[\x00-\x1f]/.test(path) || /^[a-z]:/i.test(path)) {
        return false;
    }

    return path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function isSource(path: string): boolean {
    return !ignoredPath(path) && languageForPath(path) !== undefined;
}

export function decodeSource(bytes: Uint8Array): string | undefined {
    if (bytes.includes(0)) {
        return undefined;
    }

    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return undefined;
    }
}

export function ensureSource(sources: Record<string, string>): void {
    if (Object.keys(sources).length === 0) {
        throw new Error('No supported source or text files were found within the import limits.');
    }
}

export function checkBudget(count: number, bytes: number): void {
    if (count > limits.files || bytes > limits.sourceBytes) {
        throw new Error(
            'Project exceeds the import limit (1,500 files or 16 MiB of source). Open a smaller project folder or ZIP.',
        );
    }
}

export async function fingerprint(data: ArrayBuffer): Promise<string> {
    if (!crypto.subtle) {
        throw new Error('Local project fingerprinting requires HTTPS or localhost.');
    }

    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));

    return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
