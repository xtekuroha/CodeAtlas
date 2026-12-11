import ts from 'typescript';

import { directory, joinPath } from './paths';
import type { SourceMap } from './types';

interface ProjectConfig {
    base?: string;
    aliases?: { directory: string; entries: [string, string[]][] };
    files?: Set<string>;
    include?: string[];
    exclude?: string[];
    references: string[];
}

function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function segmentMatches(pattern: string, value: string): boolean {
    let i = 0,
        j = 0,
        star = -1,
        restart = 0;

    while (j < value.length) {
        if (i < pattern.length && (pattern[i] === '?' || pattern[i] === value[j])) {
            i++;
            j++;
        } else if (pattern[i] === '*') {
            star = i++;
            restart = j;
        } else if (star >= 0) {
            i = star + 1;
            j = ++restart;
        } else {
            return false;
        }
    }

    while (pattern[i] === '*') {
        i++;
    }

    return i === pattern.length;
}

function globMatches(pattern: string, path: string): boolean {
    if (!pattern.includes('*') && !pattern.includes('?')) {
        return path === pattern || path.startsWith(pattern + '/');
    }

    const parts = pattern.split('/');
    const names = path.split('/');
    let i = 0,
        j = 0,
        star = -1,
        restart = 0;

    while (j < names.length) {
        if (parts[i] === '**') {
            star = i++;
            restart = j;
        } else if (i < parts.length && segmentMatches(parts[i], names[j])) {
            i++;
            j++;
        } else if (star >= 0) {
            i = star + 1;
            j = ++restart;
        } else {
            return false;
        }
    }

    while (parts[i] === '**') {
        i++;
    }

    return i === parts.length;
}

function includes(config: ProjectConfig, path: string): boolean {
    if (config.files?.has(path)) {
        return true;
    }

    if (config.exclude?.some((pattern) => globMatches(pattern, path))) {
        return false;
    }

    return config.include ? config.include.some((pattern) => globMatches(pattern, path)) : !config.files;
}

export function projectConfigs(sources: SourceMap): (path: string) => ProjectConfig | undefined {
    const has = (path: string) => Object.hasOwn(sources, path);
    const loaded = new Map<string, ProjectConfig>();

    function configPath(parent: string, reference: string): string | undefined {
        const path = joinPath(parent, reference);

        if (path === undefined) {
            return undefined;
        }

        return [path, path + '.json', path ? path + '/tsconfig.json' : 'tsconfig.json'].find(has);
    }

    function read(path: string, seen = new Set<string>()): ProjectConfig {
        const cached = loaded.get(path);

        if (cached) {
            return cached;
        }

        if (seen.has(path) || seen.size > 64) {
            return { references: [] };
        }

        seen.add(path);
        const folder = directory(path);
        const parsed = ts.parseConfigFileTextToJson(path, sources[path]);
        const json = (parsed.error ? undefined : parsed.config) ?? {};
        const options = json.compilerOptions ?? {};
        const config: ProjectConfig = { references: [] };

        for (const reference of typeof json.extends === 'string'
            ? [json.extends]
            : strings(json.extends)) {
            if (!reference.startsWith('.')) {
                continue;
            }

            const base = configPath(folder, reference);

            if (base) {
                Object.assign(config, read(base, seen));
            }
        }

        if (typeof options.baseUrl === 'string') {
            config.base = joinPath(folder, options.baseUrl);
        }

        if (options.paths && typeof options.paths === 'object' && !Array.isArray(options.paths)) {
            config.aliases = {
                directory: folder,
                entries: Object.entries(options.paths).map(([pattern, targets]) => [
                    pattern,
                    strings(targets),
                ]),
            };
        }

        const rootPaths = (value: unknown) =>
            strings(value).flatMap((name) => {
                const resolved = joinPath(folder, name);

                return resolved === undefined ? [] : [resolved];
            });

        if (Array.isArray(json.files)) {
            config.files = new Set(rootPaths(json.files));
        }

        if (Array.isArray(json.include)) {
            config.include = rootPaths(json.include);
        }

        if (Array.isArray(json.exclude)) {
            config.exclude = rootPaths(json.exclude);
        }

        config.references = [];
        if (Array.isArray(json.references)) {
            for (const item of json.references) {
                if (typeof item?.path !== 'string') {
                    continue;
                }

                const target = configPath(folder, item.path);

                if (target) {
                    config.references.push(target);
                }
            }
        }

        seen.delete(path);
        loaded.set(path, config);

        return config;
    }

    const byDir = new Map<string, ProjectConfig | undefined>();
    const byFile = new Map<string, ProjectConfig | undefined>();

    return (path: string): ProjectConfig | undefined => {
        if (byFile.has(path)) {
            return byFile.get(path);
        }

        const from = directory(path);

        if (!byDir.has(from)) {
            let folder = from;
            let config: ProjectConfig | undefined;

            while (true) {
                const prefix = folder ? folder + '/' : '';
                const name = ['tsconfig.json', 'jsconfig.json'].map((name) => prefix + name).find(has);

                if (name) {
                    config = read(name);
                    break;
                }

                if (!folder) {
                    break;
                }

                folder = directory(folder);
            }

            byDir.set(from, config);
        }

        const root = byDir.get(from);

        if (!root?.references.length) {
            return root;
        }

        // Solution-style projects often put source options in tsconfig.app.json.
        const seen = new Set<ProjectConfig>();

        function visit(candidate: ProjectConfig, configDir?: string): ProjectConfig | undefined {
            if (seen.has(candidate) || seen.size > 64) {
                return undefined;
            }

            seen.add(candidate);
            for (const reference of candidate.references) {
                const selected = visit(read(reference), directory(reference));

                if (selected) {
                    return selected;
                }
            }

            if (
                configDir &&
                !candidate.files &&
                !candidate.include &&
                !path.startsWith(configDir + '/')
            ) {
                return undefined;
            }

            return includes(candidate, path) ? candidate : undefined;
        }

        const config = visit(root) ?? root;

        byFile.set(path, config);

        return config;
    };
}
