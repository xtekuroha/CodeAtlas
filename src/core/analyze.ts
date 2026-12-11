import { buildGraph } from './graph';
import { javascriptParser } from './parser';
import { relevant } from './paths';
import { dependencyResolver } from './resolver';
import type { Analysis, Dependency, LanguageAdapter, Progress, SourceMap } from './types';

export { summarize } from './analytics';
export { type Analysis, type Dependency, type FileNode, type Lang, type SourceMap } from './types';
export { ANALYZER_VERSION } from './version';

const defaultAdapters: LanguageAdapter[] = [{ ...javascriptParser, createResolver: dependencyResolver }];

export function analyze(
    sources: SourceMap,
    progress?: Progress,
    adapters: readonly LanguageAdapter[] = defaultAdapters,
): Analysis {
    const inputs = Object.keys(sources)
        .sort()
        .flatMap((path) => {
            if (!relevant(path) || sources[path].includes('\0')) {
                return [];
            }

            for (const parser of adapters) {
                const language = parser.language(path);

                if (language) {
                    return [{ path, parser, language }];
                }
            }

            return [];
        });

    progress?.('parse', 0, inputs.length);
    const parsed = inputs.map(({ path, parser, language }, index) => {
        const result = parser.parse(path, sources[path], language);

        progress?.('parse', index + 1, inputs.length);

        return { ...result, parser };
    });
    const files = parsed.map((item) => item.file);
    const paths = new Set(files.map((item) => item.path));
    const resolvers = new Map(
        [...new Set(parsed.map((item) => item.parser))].map((parser) => [
            parser,
            parser.createResolver(paths, sources),
        ]),
    );
    const edges: Dependency[] = [];

    progress?.('resolve', 0, parsed.length);
    for (const [index, item] of parsed.entries()) {
        const resolve = resolvers.get(item.parser)!;

        for (const site of item.imports) {
            edges.push(resolve(item.file.path, site));
        }

        progress?.('resolve', index + 1, parsed.length);
    }

    progress?.('graph', 0, 1);
    const model = buildGraph(files, edges);

    progress?.('graph', 1, 1);

    return model;
}
