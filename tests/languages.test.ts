import { describe, expect, it } from 'vitest';

import { languageForPath, languages } from '../src/core/languages';
import { analyzeProject } from '../src/core/project';

describe('multilingual analysis', () => {
    it('identifies a cycle between Go packages without linking arbitrary member files', async () => {
        const model = await analyzeProject({
            'go.mod': 'module example.net/suite',
            'a/a.go': 'package a\nimport "example.net/suite/b"\n',
            'a/extra.go': 'package a\n',
            'b/b.go': 'package b\nimport "example.net/suite/a"\n',
        });

        expect(model.cycles).toEqual([]);
        expect(model.groupCycles).toEqual([
            {
                kind: 'package',
                names: ['example.net/suite/a', 'example.net/suite/b'],
                files: ['a/a.go', 'a/extra.go', 'b/b.go'],
            },
        ]);
        expect(model.outgoing['a/a.go']).toEqual([]);
    });
    it('recovers from a single-file parser failure while preserving healthy edges', async () => {
        const model = await analyzeProject(
            { 'data.localformat': 'broken', 'a.py': 'import b', 'b.py': '' },
            undefined,
            {
                languages: [
                    {
                        id: 'local',
                        name: 'Local format',
                        level: 2,
                        detail: 'test fixture',
                        extensions: ['localformat'],
                    },
                ],
                adapters: [
                    {
                        id: 'local',
                        parseSource() {
                            throw new Error('incompatible input');
                        },
                    },
                ],
            },
        );

        expect(model.files.find((file) => file.path === 'data.localformat')?.diagnostics?.[0]).toContain(
            'incompatible input',
        );
        expect(model.outgoing['a.py']).toEqual(['b.py']);
    });

    it('extracts Swift, Scala and Elixir import expressions without guessing internal module names', async () => {
        const model = await analyzeProject({
            'Example.swift': 'import Foundation\nstruct Foo {}\n',
            'Example.scala': 'import lib.tools.{X, Y}\nclass Sample\n',
            'main.ex': 'defmodule Main do\n  alias Shop.Tools\n  require Logger\nend',
        });

        expect(model.edges.map((edge) => [edge.from, edge.specifier, edge.status])).toEqual([
            ['Example.scala', 'lib.tools', 'unresolved'],
            ['Example.swift', 'Foundation', 'unresolved'],
            ['main.ex', 'Shop.Tools', 'unresolved'],
            ['main.ex', 'Logger', 'unresolved'],
        ]);
        expect(model.files.find((file) => file.path === 'Example.swift')?.declarations).toContain('Foo');
    });

    it('resolves Objective-C imports using include paths and records the declaration range', async () => {
        const model = await analyzeProject({
            'src/Example.m':
                '#import "Example.h"\n#import <Local.h>\n@interface Example : NSObject\n@end',
            'src/Example.h': '',
            'inc/Local.h': '',
            'compile_commands.json': JSON.stringify([
                { file: 'src/Example.m', directory: '.', arguments: ['clang', '-Iinc'] },
            ]),
        });

        expect(model.outgoing['src/Example.m']).toEqual(['inc/Local.h', 'src/Example.h']);
        expect(model.edges[0]).toMatchObject({ line: 1, endLine: 1, expression: '#import "Example.h"' });
        expect(model.files.find((file) => file.path === 'src/Example.m')?.declarations).toContain(
            'Example',
        );
    });

    it('maps Vue embedded TS imports to the original component lines and local aliases', async () => {
        const model = await analyzeProject({
            'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["src/*"]}}}',
            'src/App.vue':
                '<template><p>Hello</p></template>\n<script setup lang="ts">\nimport type { Foo } from "@/types";\n</script>\n<style src="./theme.css"></style>',
            'src/types.ts': 'export type Foo = string;',
            'src/theme.css': '',
        });

        expect(model.outgoing['src/App.vue']).toEqual(['src/theme.css', 'src/types.ts']);
        expect(model.edges[0]).toMatchObject({
            to: 'src/types.ts',
            line: 3,
            endLine: 3,
            kind: 'type',
            resolution: 'tsconfig paths mapping',
        });
    });

    it('parses YAML dependency maps safely without expanding aliases', async () => {
        const model = await analyzeProject({
            'pubspec.yaml':
                'name: client\ndependencies:\n  library:\n    path: ../library\n  http: ^1.0.0',
            'broken.yaml': 'map: [1,\n',
        });

        expect(model.files.find((file) => file.path === 'pubspec.yaml')?.diagnostics).toEqual([]);
        expect(
            model.files.find((file) => file.path === 'broken.yaml')?.diagnostics?.length,
        ).toBeGreaterThan(0);
    });
    it('recognizes languages, project manifests, documents and local text assets', async () => {
        expect(languageForPath('README')).toBe('Text');
        expect(languageForPath('docs/README.md')).toBe('Markdown');
        expect(languageForPath('app.csproj')).toBe('XML');
        expect(languageForPath('ci/config.ps1')).toBe('PowerShell');
        expect(languageForPath('logo.png')).toBeUndefined();
        expect(new Set(languages.map((language) => language.id)).size).toBe(languages.length);
        const model = await analyzeProject({
            'docs/a.md': '# Guide',
            'ignore.bin': 'x',
            'src/main.hs': 'main = pure ()',
        });

        expect(model.files.map((file) => file.path)).toEqual(['docs/a.md', 'src/main.hs']);
        expect(model.edges).toEqual([]);
    });

    it('resolves Python package imports, siblings, aliases and relative parent imports', async () => {
        const model = await analyzeProject({
            'src/pkg/__init__.py': '',
            'src/pkg/settings.py': 'VALUE = 1',
            'src/pkg/ui/__init__.py': '',
            'src/pkg/ui/main.py':
                'import pkg.settings as settings\nfrom .. import settings\nfrom . import widgets\nfrom .missing import item\nimport platform\n',
            'src/pkg/ui/widgets.py': 'def render():\n    return 1\n',
        });

        expect(model.edges.map((edge) => [edge.line, edge.status, edge.to])).toEqual([
            [1, 'internal', 'src/pkg/settings.py'],
            [2, 'internal', 'src/pkg/settings.py'],
            [3, 'internal', 'src/pkg/ui/widgets.py'],
            [4, 'unresolved', '.missing'],
            [5, 'external', 'platform'],
        ]);
        expect(model.files.find((file) => file.path.endsWith('widgets.py'))?.declarations).toEqual([
            'render',
        ]);
    });

    it('retains Python alternatives and partial syntax diagnostics without guessing', async () => {
        const model = await analyzeProject({
            'main.py': 'import lib\ndef broken(:\n',
            'lib.py': '',
            'src/lib.py': '',
        });

        expect(model.edges[0]).toMatchObject({
            status: 'ambiguous',
            candidates: ['lib.py', 'src/lib.py'],
        });
        expect(model.files.find((file) => file.path === 'main.py')?.diagnostics?.length).toBeGreaterThan(
            0,
        );
        expect(model.outgoing['main.py']).toEqual([]);
    });

    it('represents an exact Go package import without choosing a representative file', async () => {
        const model = await analyzeProject({
            'go.mod': 'module example.net/site\n\ngo 1.22',
            'cmd/main.go':
                'package main\nimport (\n "example.net/site/internal/log"\n "fmt"\n)\nfunc main() {}\n',
            'internal/log/a.go': 'package log\nfunc Write() {}\n',
            'internal/log/b.go': 'package log\ntype Entry struct{}\n',
            'internal/log/a_test.go': 'package log_test\n',
        });

        expect(model.edges[0]).toMatchObject({
            status: 'internal',
            targetKind: 'package',
            to: 'example.net/site/internal/log',
            members: ['internal/log/a.go', 'internal/log/b.go'],
            expression: '"example.net/site/internal/log"',
            line: 3,
            endLine: 3,
        });
        expect(model.edges[1]).toMatchObject({ status: 'external', to: 'fmt' });
        expect(model.outgoing['cmd/main.go']).toEqual([]);
    });

    it('honors local Go workspace membership when two module names share a prefix', async () => {
        const model = await analyzeProject({
            'go.work': 'go 1.22\nuse (\n ./svc\n ./lib\n)',
            'svc/go.mod': 'module example/svc',
            'lib/go.mod': 'module example/lib',
            'svc/main.go': 'package main\nimport "example/lib"\n',
            'lib/lib.go': 'package lib\n',
            'lib/missing.go': 'package conflict\n',
        });

        expect(model.edges[0]).toMatchObject({
            status: 'ambiguous',
            candidates: ['lib/lib.go', 'lib/missing.go'],
        });
    });

    it.each(['src/main.c', 'src/main.cpp'])(
        'uses quoted includes and the ordered compile database for %s',
        async (file) => {
            const model = await analyzeProject({
                [file]: '#include "private.h"\n#include <api.h>\n#include <stdio.h>\n#include HEADER\n',
                'includes/api.h': '',
                'src/private.h': '',
                'other/api.h': '',
                'compile_commands.json': JSON.stringify([
                    {
                        directory: '/machine/work/project/build',
                        file: '../' + file,
                        arguments: ['cc', '-I../includes', '-I', '../other', '-c', '../' + file],
                    },
                ]),
            });

            expect(model.edges.map((edge) => [edge.status, edge.to])).toEqual([
                ['internal', 'src/private.h'],
                ['internal', 'includes/api.h'],
                ['external', 'stdio.h'],
                ['dynamic', 'HEADER'],
            ]);
            expect(model.edges[1].resolution).toContain('Compilation database');
        },
    );

    it('keeps competing include directories in distinct compilation commands ambiguous', async () => {
        const model = await analyzeProject({
            'src/main.cpp': '#include "utils.hpp"\n',
            'a/utils.hpp': '',
            'b/utils.hpp': '',
            'compile_commands.json': JSON.stringify(
                ['a', 'b'].map((directory) => ({
                    file: 'src/main.cpp',
                    directory: '.',
                    command: 'c++ -I"' + directory + '" -c src/main.cpp',
                })),
            ),
        });

        expect(model.edges[0]).toMatchObject({
            status: 'ambiguous',
            candidates: ['a/utils.hpp', 'b/utils.hpp'],
        });
    });

    it('connects HTML script and style links to their actual assets and CSS imports', async () => {
        const model = await analyzeProject({
            'public/docs/index.html':
                '<base href="../"><script src="main.js"></script><link href="theme/base.css" rel="stylesheet">',
            'public/main.js': 'import("./missing.js");',
            'public/theme/base.css': '@import "./fonts.css";',
            'public/theme/fonts.css': 'a { color: red; }',
        });

        expect(model.outgoing['public/docs/index.html']).toEqual([
            'public/main.js',
            'public/theme/base.css',
        ]);
        expect(model.outgoing['public/theme/base.css']).toEqual(['public/theme/fonts.css']);
    });

    it('keeps original multiline JS expression, its line range and resolution reason', async () => {
        const expression = 'import {\n value\n} from "./source";';
        const model = await analyzeProject({
            'src/main.ts': expression,
            'src/source.ts': 'export const value = 1;',
        });

        expect(model.edges[0]).toMatchObject({
            line: 1,
            endLine: 3,
            expression,
            targetKind: 'file',
            status: 'internal',
        });
        expect(model.edges[0].resolution).toContain('Relative');
        expect(model.timings!.parseMs).toBeGreaterThanOrEqual(0);
    });

    it('supports cancellation at a real progress boundary', async () => {
        const controller = new AbortController();
        const result = analyzeProject(
            { 'a.py': 'import b', 'b.py': 'import a' },
            (stage, done) => {
                if (stage === 'parse' && done === 1) {
                    controller.abort();
                }
            },
            { signal: controller.signal },
        );

        await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('reports a mixed-language cycle only for confirmed files', async () => {
        const model = await analyzeProject({
            'a.ts': 'import "./b.css"',
            'b.css': '@import "./a.ts";',
            'assets/view.svelte': '<h1>Example</h1>',
        });

        expect(model.cycles).toEqual([['a.ts', 'b.css']]);
        expect(model.files.find((file) => file.path.endsWith('.svelte'))?.exports).toEqual([]);
    });
});
