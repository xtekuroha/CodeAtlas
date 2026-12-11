import { describe, expect, it } from 'vitest';

import { buildGraph } from '../src/core/graph';
import type { Analysis, Dependency } from '../src/core/types';
import { layoutMap } from '../src/visualization/layout';
import {
    buildMap,
    directoryColor,
    EDGE_LIMIT,
    externalKey,
    NODE_LIMIT,
    tracePath,
} from '../src/visualization/model';
import type { Box, MapOptions } from '../src/visualization/types';
import { fitCamera, focusCamera, zoomCamera } from '../src/visualization/viewport';

type FixtureImport = [string, string, Dependency['status']?, Dependency['kind']?];

function fixture(paths: string[], imports: FixtureImport[]): Analysis {
    const sites: Dependency[] = imports.map(
        ([from, to, status = 'internal', kind = 'runtime'], index) => ({
            from,
            to,
            status,
            kind,
            specifier: to,
            line: index + 1,
            form: 'import',
            expression: `import '${to}'`,
        }),
    );

    return buildGraph(
        paths.map((path) => ({ path, language: 'TS', lines: 4, exports: [] })),
        sites,
    );
}

function options(project: Analysis, changes: Partial<MapOptions> = {}): MapOptions {
    return {
        mode: 'dependencies',
        visiblePaths: new Set(project.files.map((file) => file.path)),
        selected: null,
        collapsed: new Set(),
        showExternal: false,
        ...changes,
    };
}

const project = fixture(
    ['src/view.ts', 'src/io/open.ts', 'src/io/save.ts', 'test.ts'],
    [
        ['src/view.ts', 'src/io/open.ts'],
        ['src/view.ts', 'src/io/save.ts', 'internal', 'type'],
        ['src/view.ts', 'react', 'external'],
        ['src/view.ts', './missing', 'unresolved'],
        ['test.ts', 'src/view.ts'],
    ],
);

describe('shared map projections', () => {
    it('aggregates cross-directory edges with exact provenance and expands back to files', () => {
        const overview = buildMap(project, options(project, { collapsed: new Set(['src/io']) }));
        const group = overview.nodes.find((node) => node.directory === 'src/io')!;

        expect(overview.nodes).toHaveLength(3);
        expect(group.members).toEqual(['src/io/open.ts', 'src/io/save.ts']);
        const link = overview.edges.find((edge) => edge.to === group.id)!;

        expect(link.kind).toBe('runtime');
        expect(link.sites.map((site) => [site.from, site.line])).toEqual([
            ['src/view.ts', 1],
            ['src/view.ts', 2],
        ]);
        const detail = buildMap(project, options(project, { scope: new Set(group.members) }));

        expect(detail.nodes.every((node) => node.category === 'file')).toBe(true);
    });

    it('filters unknown targets, external packages and files outside the selected language filter', () => {
        const map = buildMap(
            project,
            options(project, {
                visiblePaths: new Set(['src/view.ts', 'src/io/save.ts']),
                showExternal: true,
            }),
        );

        expect(map.nodes).toHaveLength(3);
        expect(map.edges.map((edge) => edge.kind).sort()).toEqual(['external', 'type']);
        expect(map.ownerOf.has(externalKey('react'))).toBe(true);
        expect(map.ownerOf.has('./missing')).toBe(false);
    });

    it('shows package-level targets as separate entities, without asserting a file-to-file import', () => {
        const site: Dependency = {
            ...project.edges[0],
            to: 'example/model',
            targetKind: 'package',
            members: ['src/io/open.ts', 'src/io/save.ts'],
        };
        const graph = buildGraph(project.files, [site]);
        const map = buildMap(graph, options(graph));
        const entity = map.nodes.find((node) => node.targetKind === 'package')!;

        expect(entity.definitions).toEqual(site.members);
        expect(map.edges).toHaveLength(1);
        expect(map.edges[0].to).toBe(entity.id);
        expect(tracePath(graph, site.from, 'src/io/open.ts')).toEqual([]);
    });

    it('makes focus, architecture, dependencies and cycles distinct projections', () => {
        const neighborhood = buildMap(
            project,
            options(project, { mode: 'focus', selected: 'test.ts', showExternal: true }),
        );

        expect([...neighborhood.ownerOf.keys()].sort()).toEqual(['src/view.ts', 'test.ts']);
        const architecture = buildMap(project, options(project, { mode: 'architecture' }));

        expect(architecture.nodes.some((node) => node.category === 'module')).toBe(true);
        const files = buildMap(project, options(project));

        expect(files.nodes.every((node) => node.category === 'file')).toBe(true);
        expect(files.containers.some((group) => group.parent !== undefined)).toBe(true);
        expect(buildMap(project, options(project, { mode: 'cycles' })).nodes).toHaveLength(0);
        const cycle = fixture(
            ['a.ts', 'b.ts', 'entry.ts'],
            [
                ['a.ts', 'b.ts'],
                ['b.ts', 'a.ts'],
                ['entry.ts', 'a.ts'],
            ],
        );
        const cyclic = buildMap(cycle, options(cycle, { mode: 'cycles' }));

        expect(cyclic.containers.map((group) => group.name)).toEqual(['Cycle 1']);
        expect(cyclic.edges).toHaveLength(2);
        expect(cyclic.nodes.every((node) => node.cyclic)).toBe(true);
    });

    it('draws package SCCs as package relationships with originating file provenance', () => {
        const packages = fixture(['a/a.go', 'b/b.go'], []);

        packages.edges = [
            {
                from: 'a/a.go',
                to: 'demo/b',
                members: ['b/b.go'],
                targetKind: 'package',
                specifier: 'demo/b',
                line: 4,
                kind: 'runtime',
                form: 'import',
                status: 'internal',
            },
            {
                from: 'b/b.go',
                to: 'demo/a',
                members: ['a/a.go'],
                targetKind: 'package',
                specifier: 'demo/a',
                line: 7,
                kind: 'runtime',
                form: 'import',
                status: 'internal',
            },
        ];
        packages.groupCycles = [
            { kind: 'package', names: ['demo/a', 'demo/b'], files: ['a/a.go', 'b/b.go'] },
        ];
        const map = buildMap(packages, options(packages, { mode: 'cycles' }));

        expect(map.nodes.map((node) => node.category)).toEqual(['entity', 'entity']);
        expect(map.containers[0].name).toBe('Package cycle 1');
        expect(map.edges.map((edge) => edge.sites[0].line)).toEqual([4, 7]);
        expect(map.edges[0].from).toBe(map.edges[1].to);
        expect(map.edges[0].to).toBe(map.edges[1].from);
        expect(map.ownerOf.has('a/a.go')).toBe(false);
    });

    it('follows a directed route through intermediate modules', () => {
        expect(tracePath(project, 'test.ts', 'src/io/save.ts')).toEqual([
            'test.ts',
            'src/view.ts',
            'src/io/save.ts',
        ]);
        expect(tracePath(project, 'src/io/save.ts', 'test.ts')).toEqual([]);
    });

    it('reaches every file in a wide directory through bounded ranges', () => {
        const large = fixture(
            Array.from({ length: 190 }, (_, index) => `src/f${String(index).padStart(3, '0')}.ts`),
            [],
        );
        const overview = buildMap(large, options(large));

        expect(overview.nodes.length).toBeLessThanOrEqual(NODE_LIMIT);
        expect(overview.ownerOf.size).toBe(190);
        const target = 'src/f111.ts';
        const group = overview.nodes.find((node) => node.id === overview.ownerOf.get(target))!;
        const detail = buildMap(large, options(large, { scope: new Set(group.members) }));

        expect(detail.nodes.find((node) => node.members.includes(target))?.category).toBe('file');
    });

    it('keeps dense folder graphs navigable without dropping files', () => {
        const paths: string[] = [];
        const links: FixtureImport[] = [];
        const path = (folder: number, file: number): string => `src/module-${folder}/f${file}.ts`;

        for (let folder = 0; folder < 34; folder++) {
            for (let file = 0; file < 34; file++) {
                paths.push(path(folder, file));
                if (folder !== file) {
                    links.push([path(folder, file), path(file, folder)]);
                }
            }
        }

        const large = fixture(paths, links);
        const found = new Set<string>();
        const scopes: Array<Set<string> | undefined> = [undefined];

        while (scopes.length > 0) {
            const scope = scopes.pop();
            const view = buildMap(large, options(large, { scope }));

            expect(view.nodes.length).toBeLessThanOrEqual(NODE_LIMIT);
            expect(view.edges.length).toBeLessThanOrEqual(EDGE_LIMIT);
            for (const node of view.nodes) {
                if (node.category === 'file') {
                    found.add(node.members[0]);
                } else {
                    expect(node.members.length).toBeLessThan(scope?.size ?? paths.length);
                    scopes.push(new Set(node.members));
                }
            }
        }

        expect(found).toEqual(new Set(paths));
    });
});

function overlaps(first: Box, second: Box): boolean {
    return (
        first.x < second.x + second.width &&
        second.x < first.x + first.width &&
        first.y < second.y + second.height &&
        second.y < first.y + first.height
    );
}

describe('layered placement and camera', () => {
    it('routes antiparallel edges visibly in both directions and positions nodes deterministically', async () => {
        const cycle = fixture(
            ['a.ts', 'b.ts'],
            [
                ['a.ts', 'b.ts'],
                ['b.ts', 'a.ts'],
            ],
        );
        const map = buildMap(cycle, options(cycle));
        const first = await layoutMap(map);
        const second = await layoutMap(map);

        expect(first.nodes).toEqual(second.nodes);
        expect(first.edges).toHaveLength(2);
        expect(first.edges[0].points).not.toEqual([...first.edges[1].points].reverse());
        expect(directoryColor('src/ui/panels')).toBe(directoryColor('src/ui'));
    });

    it('keeps cards inside nested containers without overlapping neighboring cards', async () => {
        const map = buildMap(project, options(project));
        const layout = await layoutMap(map, 'DOWN');

        expect(layout.edges.length).toBe(map.edges.length);
        const boxes = Object.values(layout.nodes);

        for (const [index, box] of boxes.entries()) {
            expect(boxes.slice(index + 1).some((other) => overlaps(box, other))).toBe(false);
        }

        for (const [child, parent] of map.parentOf) {
            const card = layout.nodes[child];
            const container = layout.containers[parent];

            expect(card.x).toBeGreaterThanOrEqual(container.x);
            expect(card.y).toBeGreaterThanOrEqual(container.y);
            expect(card.x + card.width).toBeLessThanOrEqual(container.x + container.width);
            expect(card.y + card.height).toBeLessThanOrEqual(container.y + container.height);
        }

        const size = { width: 390, height: 640 };
        const home = fitCamera(size, layout);

        expect(zoomCamera(home, 1.4, { x: 70, y: 120 }).scale).toBeGreaterThan(home.scale);
        const target = boxes[0];
        const focused = focusCamera(size, target, home);

        expect((target.x + target.width / 2) * focused.scale + focused.x).toBeCloseTo(size.width / 2);
    });
});
