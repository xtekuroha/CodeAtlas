import { describe, expect, it } from 'vitest';

import { analyze, summarize } from '../src/core/analyze';
import { buildGraph } from '../src/core/graph';
import type { Dependency, FileNode, LanguageAdapter } from '../src/core/types';
import { dashboard, workspace } from './core.fixtures';

it('allows a new parser and resolver to share the graph builder', () => {
    const adapter: LanguageAdapter = {
        language: (path) => (path.endsWith('.fixture') ? 'JS' : undefined),
        parse: (path, text, language) => ({
            file: { path, language, lines: 1, exports: [] },
            imports: text
                ? [{ specifier: text, computed: false, kind: 'runtime', form: 'import', line: 1 }]
                : [],
        }),
        createResolver: (paths) => (from, site) => {
            const to = site.specifier + '.fixture';

            return { ...site, from, to, status: paths.has(to) ? 'internal' : 'unresolved' };
        },
    };
    const graph = analyze({ 'root.fixture': 'leaf', 'leaf.fixture': '' }, undefined, [adapter]);

    expect(graph.outgoing['root.fixture']).toEqual(['leaf.fixture']);
    expect(graph.incoming['leaf.fixture']).toEqual(['root.fixture']);
});

describe('repository dependency analysis', () => {
    const graph = analyze(dashboard);

    it('resolves directory indexes, JS-to-TS extensions and JSX/TSX with original lines', () => {
        expect(
            graph.edges
                .filter((edge) => edge.from === 'src/app.tsx')
                .map(({ to, kind, form, line }) => [to, kind, form, line]),
        ).toEqual([
            ['src/ui/button/index.tsx', 'runtime', 'import', 1],
            ['src/ui/button/index.tsx', 'type', 'import', 1],
            ['src/cycle/a.ts', 'runtime', 'reexport', 2],
            ['src/legacy/widget.js', 'runtime', 'dynamic', 3],
            ['react', 'runtime', 'import', 4],
        ]);
        expect(graph.files.find((file) => file.path === 'src/app.tsx')?.exports).toEqual([
            'App',
            'current',
        ]);
        expect(graph.files.find((file) => file.path === 'src/ui/button/index.tsx')?.exports).toEqual([
            'Button',
            'Theme',
        ]);
    });
    it('captures CommonJS and records unique local neighbours independently of declaration counts', () => {
        expect(graph.edges.find((edge) => edge.form === 'require')).toMatchObject({
            to: 'src/legacy/format.cjs',
            status: 'internal',
        });
        expect(graph.files.find((file) => file.path === 'src/legacy/format.cjs')?.exports).toEqual([
            'format',
        ]);
        expect(graph.incoming['src/ui/button/index.tsx']).toEqual(['src/app.tsx']);
        expect(graph.outgoing['src/app.tsx']).toEqual([
            'src/cycle/a.ts',
            'src/legacy/widget.js',
            'src/ui/button/index.tsx',
        ]);
    });
    it('returns cyclic strongly connected components and measurable architecture statistics', () => {
        expect(graph.cycles).toEqual([['src/cycle/a.ts', 'src/cycle/b.ts']]);
        expect(graph.files).toHaveLength(7);
        expect(graph.totalLines).toBe(12);
        const metrics = summarize(graph);

        expect(metrics).toMatchObject({
            languages: { TSX: 2, TS: 2, JS: 2, JSX: 1 },
            internalSites: 7,
            externalSites: 1,
            unresolvedSites: 0,
            entryCandidates: ['src/app.tsx', 'src/empty.jsx'],
            externalPackages: ['react'],
        });
        expect(metrics.topIncoming[0]).toMatchObject({ path: 'src/cycle/a.ts', incoming: 2 });
        expect(metrics.topOutgoing[0]).toMatchObject({ path: 'src/app.tsx', outgoing: 3 });
    });
    it('matches nearest configuration, solution references, inherited paths, baseUrl and fallback arrays', () => {
        const result = analyze(workspace);

        expect(result.outgoing['src/main.ts']).toEqual(['src/helper.ts']);
        expect(result.outgoing['tools/main.ts']).toEqual(['tools/helper.ts']);
        expect(result.outgoing['packages/x/start.ts']).toEqual([
            'packages/x/lib/local/index.ts',
            'packages/x/lib/util.ts',
        ]);
        expect(result.edges.find((edge) => edge.specifier === '@/missing')?.status).toBe('unresolved');
    });
    it('keeps reference defaults inside their package and accepts a local jsconfig', () => {
        const result = analyze({
            'tsconfig.json': '{"files":[],"references":[{"path":"./packages/kit"}]}',
            'packages/kit/tsconfig.json': '{"compilerOptions":{"paths":{"kit/*":["src/*"]}}}',
            'packages/kit/src/add.ts': '',
            'top.ts': 'import "kit/add";',
            'scripts/jsconfig.json': '{"compilerOptions":{"baseUrl":"."}}',
            'scripts/run.cjs': 'require("math");',
            'scripts/math.js': '',
        });

        expect(result.edges.find((edge) => edge.from === 'top.ts')).toMatchObject({
            status: 'external',
            to: 'kit',
        });
        expect(result.outgoing['scripts/run.cjs']).toEqual(['scripts/math.js']);
    });
    it('respects origin of inherited configuration and specificity of paths', () => {
        const result = analyze({
            'cfg/base.json':
                '{"compilerOptions":{"paths":{"@/*":["lib/*"],"@/ui/*":["controls/*"],"@/ui/button":["./special"]}}}',
            'cfg/lib/thing.ts': '',
            'cfg/controls/input.ts': '',
            'cfg/special.ts': '',
            'tsconfig.json': '{"extends":"./cfg/base"}',
            'app.ts': 'import "@/ui/button";import "@/ui/input";import "@/thing";',
        });

        expect(result.outgoing['app.ts']).toEqual([
            'cfg/controls/input.ts',
            'cfg/lib/thing.ts',
            'cfg/special.ts',
        ]);
    });
    it('preserves unresolvable paths and expressions without inventing target files', () => {
        const result = analyze({
            'a.js': 'import "./absent"; import("/external.js"); const p = getPath(); import(p); require(variable); import("../../../x");',
            'external.js': '',
            'x.ts': '',
        });

        expect(result.edges.map((edge) => [edge.specifier, edge.status])).toEqual([
            ['./absent', 'unresolved'],
            ['/external.js', 'unresolved'],
            ['p', 'dynamic'],
            ['variable', 'dynamic'],
            ['../../../x', 'unresolved'],
        ]);
        expect(result.outgoing['a.js']).toEqual([]);
    });
    it('resolves static template strings, concatenation and lexical const bindings without executing expressions', () => {
        const result = analyze({
            'a.ts': [
                'const target = "./b"; const ignored = "b";',
                'import(target + ".js");',
                'import(`./${ignored}`);',
                'let variable = "./b"; import(variable);',
                'function custom(require) { require("./fake"); }',
                'function shadow(target: string) { import(target); }',
                'require("./b");',
            ].join('\n'),
            'b.js': '',
        });

        expect(result.edges.map((edge) => [edge.line, edge.status])).toEqual([
            [2, 'internal'],
            [3, 'internal'],
            [4, 'dynamic'],
            [6, 'dynamic'],
            [7, 'internal'],
        ]);
        expect(result.edges.at(-1)?.form).toBe('require');
    });
    it('keeps type-only imports, type queries and reexports distinct from runtime', () => {
        const result = analyze({
            'x.ts': [
                'import type {A} from "./a";',
                'import {type A as A2} from "./a";',
                'export type * from "./a";',
                'export {type A as A3, other} from "./a";',
                'type T = import("./a").A;',
                'import mod = require("./a");',
            ].join('\n'),
            'a.ts': 'export type A=number;export const other=1;',
        });

        expect(result.edges.map((edge) => [edge.line, edge.kind, edge.form])).toEqual([
            [1, 'type', 'import'],
            [2, 'type', 'import'],
            [3, 'type', 'reexport'],
            [4, 'runtime', 'reexport'],
            [4, 'type', 'reexport'],
            [5, 'type', 'import'],
            [6, 'runtime', 'require'],
        ]);
    });
    it('separates package names from subpaths, ignores fake imports and unsupported sources', () => {
        const result = analyze({
            'a.mjs':
                'import "@scope/pkg/ui"; import "node:path"; const fake = "require(123)"; /* import("fake") */',
            'node_modules/lib/index.js': '',
            'dist/index.ts': '',
            'build/a.js': '',
            'coverage/a.js': '',
            '.git/a.js': '',
            'logo.ts': 'abc\0binary',
            'public/deps.min.js': '',
            'readme.md': '',
            'package.json': '{}',
        });

        expect(result.files.map((file) => file.path)).toEqual(['a.mjs']);
        expect(result.edges.map((edge) => [edge.to, edge.status])).toEqual([
            ['@scope/pkg', 'external'],
            ['node:path', 'external'],
        ]);
    });
    it('counts physical source lines and records self-loops', () => {
        const result = analyze({
            'empty.ts': '',
            'x.ts': 'import "./x";\r\n\r\n',
            'y.ts': 'const a = 0;',
        });

        expect(result.files.map((file) => file.lines)).toEqual([0, 2, 1]);
        expect(result.cycles).toEqual([['x.ts']]);
    });
    it('extracts public bindings and explicit wildcard/namespace exports', () => {
        const result = analyze({
            'a.ts': 'export const {a, b: c} = {a:1,b:2}; export default function(){}; export * as util from "./helpers"; export * from "./helpers";',
            'helpers.ts': 'export const foo = 1;',
            'other.cjs': 'module.exports = {hello: 1, greet(){}}; exports["named"] = 1;',
        });

        expect(result.files.find((file) => file.path === 'a.ts')?.exports).toEqual([
            '* from ./helpers',
            'a',
            'c',
            'default',
            'util',
        ]);
        expect(result.files.find((file) => file.path === 'other.cjs')?.exports).toEqual([
            'greet',
            'hello',
            'module.exports',
            'named',
        ]);
    });
    it('reports real progress and is deterministic under input reordering', () => {
        const progress: Array<[string, number, number]> = [];

        expect(
            analyze(Object.fromEntries(Object.entries(dashboard).reverse()), (...args) =>
                progress.push(args),
            ),
        ).toEqual(graph);
        expect(progress[0]).toEqual(['parse', 0, 7]);
        expect(progress).toContainEqual(['resolve', 7, 7]);
        expect(progress.at(-1)).toEqual(['graph', 1, 1]);
    });
    it('handles a deep dependency chain without recursive graph traversal', () => {
        const files: FileNode[] = Array.from({ length: 12000 }, (_, i) => ({
            path: i + '.ts',
            language: 'TS',
            lines: 1,
            exports: [],
        }));
        const edges: Dependency[] = files.slice(1).map((file, i) => ({
            from: files[i].path,
            to: file.path,
            specifier: file.path,
            form: 'import',
            kind: 'runtime',
            status: 'internal',
            line: 1,
        }));

        expect(buildGraph(files, edges).cycles).toEqual([]);
    });
});
