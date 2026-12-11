import { cAdapters } from './adapters/cFamily';
import { configurationAdapters } from './adapters/configuration';
import { goAdapter } from './adapters/go';
import { javascriptAdapters } from './adapters/javascript';
import { moduleAdapters } from './adapters/modules';
import { pythonAdapter } from './adapters/python';
import { webAdapters } from './adapters/web';
import { ecosystemAdapters } from './ecosystems';
import { buildGraph } from './graph';
import { languageForPath, type LanguageInfo, languages } from './languages';
import { relevant } from './paths';
import type { Extraction, LanguageAdapter, ModuleSite, Resolution, ResolveContext } from './plugin';
import { SourceReader } from './readSource';
import { physicalLines } from './syntax';
import type { Analysis, Dependency, FileNode, Progress, SourceMap } from './types';

export interface ProjectOptions {
    languages?: readonly LanguageInfo[];
    adapters?: readonly LanguageAdapter[];
    grammarAssets?: Readonly<Record<string, string>>;
    signal?: AbortSignal;
}

function sourceLanguages(sources: SourceMap, registry: readonly LanguageInfo[]): Map<string, string> {
    const byPath = new Map<string, string>();

    for (const path of Object.keys(sources).sort()) {
        const language = languageForPath(path, registry);

        if (language && relevant(path) && !sources[path].includes('\0')) {
            byPath.set(path, language);
        }
    }

    return byPath;
}

async function resolveSite(
    site: ModuleSite,
    adapter: LanguageAdapter | undefined,
    context: ResolveContext,
): Promise<Dependency> {
    let result: Resolution;

    if (site.dynamic) {
        result = {
            to: site.specifier,
            status: 'dynamic',
            resolution: 'Runtime expression or preprocessing required',
            targetKind: 'module',
        };
    } else {
        result = (await adapter?.resolve?.(site, context)) ?? {
            to: site.specifier,
            status: 'unresolved',
            resolution: 'No resolver for this declaration',
            targetKind: 'module',
        };
    }

    return {
        from: context.path,
        specifier: site.specifier,
        form: site.form,
        kind: site.kind,
        line: site.line,
        endLine: site.endLine,
        expression: site.expression,
        ...result,
    };
}

export async function analyzeProject(
    sources: SourceMap,
    progress?: Progress,
    options: ProjectOptions = {},
): Promise<Analysis> {
    const registry = [...languages, ...(options.languages ?? [])];
    const byId = new Map(registry.map((language) => [language.id, language]));
    const allAdapters = [
        ...javascriptAdapters,
        pythonAdapter,
        goAdapter,
        ...cAdapters,
        ...webAdapters,
        ...moduleAdapters,
        ...configurationAdapters,
        ...ecosystemAdapters(),
        ...(options.adapters ?? []),
    ];
    const adapters = new Map(allAdapters.map((adapter) => [adapter.id, adapter]));
    const languageByPath = sourceLanguages(sources, registry);
    const files: FileNode[] = [];
    const extractions = new Map<string, Extraction>();
    const reader = new SourceReader(options.grammarAssets);
    let lastYield = performance.now();

    async function checkpoint(): Promise<void> {
        if (options.signal && performance.now() - lastYield > 25) {
            await new Promise<void>((resume) => setTimeout(resume, 0));
            lastYield = performance.now();
        }

        options.signal?.throwIfAborted();
    }

    const parseStart = performance.now();

    progress?.('parse', 0, languageByPath.size);

    try {
        for (const [path, language] of languageByPath) {
            await checkpoint();
            const source = sources[path];
            let extracted: Extraction;

            try {
                extracted = await reader.read(path, source, byId.get(language)!, adapters.get(language));
            } catch (error) {
                // A failed grammar must not hide a file or discard successful analysis of its neighbours.
                const reason = error instanceof Error ? error.message : String(error);

                extracted = {
                    exports: [],
                    sites: [],
                    diagnostics: ['Analysis unavailable for this file: ' + reason],
                };
            }

            files.push({
                path,
                language,
                lines: physicalLines(source),
                exports: [...new Set(extracted.exports)].sort(),
                diagnostics: extracted.diagnostics,
                declarations: extracted.declarations,
                namespace: extracted.namespace,
            });
            extractions.set(path, extracted);
            progress?.('parse', files.length, languageByPath.size);
        }
    } finally {
        reader.dispose();
    }

    const resolveStart = performance.now();
    const cache = new Map<string, unknown>();
    const edges: Dependency[] = [];

    progress?.('resolve', 0, files.length);

    for (const [index, file] of files.entries()) {
        await checkpoint();
        const context: ResolveContext = {
            path: file.path,
            language: file.language,
            sources,
            files: extractions,
            languageByPath,
            cache,
        };

        for (const site of extractions.get(file.path)!.sites) {
            edges.push(await resolveSite(site, adapters.get(file.language), context));
        }

        progress?.('resolve', index + 1, files.length);
    }

    options.signal?.throwIfAborted();
    const graphStart = performance.now();

    progress?.('graph', 0, 1);
    const graph = buildGraph(files, edges);

    graph.timings = {
        parseMs: resolveStart - parseStart,
        resolveMs: graphStart - resolveStart,
        graphMs: performance.now() - graphStart,
    };
    progress?.('graph', 1, 1);

    return graph;
}
