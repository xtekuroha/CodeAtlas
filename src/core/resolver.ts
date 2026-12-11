import { projectConfigs } from './config';
import { directory, joinPath } from './paths';
import type { Dependency, ImportSite, SourceMap } from './types';

const extensions = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'];
const substitutions: Record<string, string[]> = {
    '.js': ['.ts', '.tsx', '.d.ts', '.js', '.jsx'],
    '.jsx': ['.tsx', '.d.ts', '.jsx'],
    '.mjs': ['.mts', '.d.mts', '.mjs'],
    '.cjs': ['.cts', '.d.cts', '.cjs'],
};

export function dependencyResolver(
    files: Set<string>,
    sources: SourceMap,
): (from: string, site: ImportSite) => Dependency {
    const configFor = projectConfigs(sources);

    function lookup(path: string | undefined): string | undefined {
        if (path === undefined) {
            return undefined;
        }

        const filename = path.slice(path.lastIndexOf('/') + 1);
        const extension = filename.includes('.') ? filename.slice(filename.lastIndexOf('.')) : '';

        if (substitutions[extension]) {
            const stem = path.slice(0, -extension.length);

            for (const candidateExtension of substitutions[extension]) {
                if (files.has(stem + candidateExtension)) {
                    return stem + candidateExtension;
                }
            }
        }

        if (files.has(path)) {
            return path;
        }

        for (const candidateExtension of extensions) {
            if (files.has(path + candidateExtension)) {
                return path + candidateExtension;
            }
        }

        const index = path ? path + '/index' : 'index';

        for (const candidateExtension of extensions) {
            if (files.has(index + candidateExtension)) {
                return index + candidateExtension;
            }
        }

        return undefined;
    }

    type Target = Pick<Dependency, 'to' | 'status' | 'resolution'>;
    function target(from: string, name: string): Target {
        const missing: Target = {
            to: name,
            status: 'unresolved',
            resolution: 'No matching repository module',
        };
        const local = (
            path: string | undefined,
            resolution = 'Relative file, extension substitution or directory index',
        ): Target => (path ? { to: path, status: 'internal', resolution } : missing);

        if (name === '.' || name === '..' || name.startsWith('./') || name.startsWith('../')) {
            return local(lookup(joinPath(directory(from), name)));
        }

        const config = configFor(from);
        const aliases = config?.aliases;

        if (aliases) {
            let match: { targets: string[]; wildcard: string; score: number } | undefined;

            for (const [pattern, targets] of aliases.entries) {
                const star = pattern.indexOf('*');

                if (star < 0) {
                    if (pattern === name) {
                        match = { targets, wildcard: '', score: Infinity };
                        break;
                    }
                } else {
                    const prefix = pattern.slice(0, star);
                    const suffix = pattern.slice(star + 1);

                    if (
                        (!match || prefix.length > match.score) &&
                        name.startsWith(prefix) &&
                        name.endsWith(suffix) &&
                        name.length >= prefix.length + suffix.length
                    ) {
                        match = {
                            targets,
                            score: prefix.length,
                            wildcard: name.slice(star, name.length - suffix.length),
                        };
                    }
                }
            }

            if (match) {
                for (const replacement of match.targets) {
                    const path = lookup(
                        joinPath(
                            config?.base ?? aliases.directory,
                            replacement.replace('*', () => match!.wildcard),
                        ),
                    );

                    if (path) {
                        return local(path, 'tsconfig paths mapping');
                    }
                }

                // A declared alias that misses every candidate should be visible in diagnostics.
                if (match.score > 0) {
                    return missing;
                }
            }
        }

        if (config?.base !== undefined) {
            const path = lookup(joinPath(config.base, name));

            if (path) {
                return local(path, 'tsconfig baseUrl');
            }
        }

        if (/^(node:|https?:\/\/)/.test(name)) {
            return { status: 'external', to: name };
        }

        if (name.startsWith('data:')) {
            return { status: 'external', to: 'data:' };
        }

        const bare = /^(?:(@[\w.~-]+\/[\w.~-]+)|([\w~-][\w.~-]*))(?:\/.*)?$/u.exec(name);

        return bare ? { to: bare[1] ?? bare[2], status: 'external' } : missing;
    }

    return (from: string, site: ImportSite): Dependency => {
        const resolved = site.computed
            ? {
                  to: site.specifier,
                  status: 'dynamic' as const,
                  resolution: 'Expression depends on runtime values',
              }
            : target(from, site.specifier);

        return {
            from,
            specifier: site.specifier,
            kind: site.kind,
            line: site.line,
            endLine: site.endLine ?? site.line,
            expression: site.expression ?? site.specifier,
            form: site.form,
            ...resolved,
            targetKind: resolved.status === 'external' ? 'package' : 'file',
            resolution: resolved.resolution ?? 'Package specifier outside the repository',
        };
    };
}
