import type { Analysis, Dependency, Lang } from '../core/types';
import {
    basename,
    commonDirectory,
    EDGE_LIMIT,
    externalKey,
    NODE_LIMIT,
    projectNodes,
    targetMember,
} from './projection';
import type { SemanticCycles } from './semanticCycles';
import { projectSemanticCycles } from './semanticCycles';
import type {
    ArchitectureMap,
    ColorMode,
    MapContainer,
    MapEdge,
    MapNode,
    MapOptions,
    Theme,
} from './types';

export { EDGE_LIMIT, externalKey, NODE_LIMIT, parentDir } from './projection';
export type { ColorMode, Theme } from './types';

const swatches = ['#197563', '#54718b', '#a16c30', '#646f45', '#8a6558', '#427b83'];
const darkSwatches = ['#81cfb3', '#99b8d2', '#e4b978', '#bac99a', '#d2ab9a', '#97cbd1'];

function colorFor(value: string, theme: Theme): string {
    let hash = 0;

    for (const character of value) {
        hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    }

    const palette = theme === 'dark' ? darkSwatches : swatches;

    return palette[hash % palette.length];
}

export function directoryColor(directory: string, theme: Theme = 'light'): string {
    const parts = directory.split('/');
    const name = parts[0] === 'src' ? (parts[1] ?? 'src') : parts[0];

    return colorFor(name, theme);
}

export function languageColor(language: Lang, theme: Theme = 'light'): string {
    return colorFor(language, theme);
}

export function nodeColor(node: MapNode, mode: ColorMode, theme: Theme): string {
    if (mode === 'cycles' && node.cyclic) {
        return theme === 'light' ? '#9a6027' : '#ecca8f';
    }

    if (mode === 'language' && node.file) {
        return languageColor(node.file.language, theme);
    }

    if (mode === 'degree') {
        const degree = node.incoming + node.outgoing;
        const shades =
            theme === 'dark' ? ['#a0b7ad', '#89c7ac', '#6de0b9'] : ['#759286', '#38856e', '#08644e'];

        if (degree >= 5) {
            return shades[2];
        }

        return shades[Number(degree > 1)];
    }

    return directoryColor(node.directory, theme);
}

function groupContainers(
    nodes: MapNode[],
    mode: MapOptions['mode'],
    cycles: Map<string, number>,
): Pick<ArchitectureMap, 'containers' | 'parentOf'> {
    const groups = new Map<string, MapContainer>();
    const parentOf = new Map<string, string>();
    const filePaths = nodes.filter((node) => node.category === 'file').map((node) => node.members[0]);
    const common = commonDirectory(filePaths);

    for (const node of nodes) {
        if (
            (!node.cycleGroup && node.category !== 'file') ||
            (mode === 'architecture' && nodes.some((entry) => entry.category === 'module'))
        ) {
            continue;
        }

        let folders: string[] = [];
        const path = node.members[0];

        if (node.cycleGroup) {
            folders = [node.cycleGroup];
        } else if (mode === 'cycles' && cycles.has(path)) {
            folders = ['Cycle ' + ((cycles.get(path) ?? 0) + 1)];
        } else if (node.directory) {
            const segments = node.directory.split('/');
            const first = common || segments[0];

            folders.push(first);
            if (node.directory !== first) {
                folders.push(node.directory);
            }
        }

        let parent: string | undefined;

        for (const folder of folders) {
            const id = 'container:' + folder;

            if (!groups.has(id)) {
                let name = folder;

                if (parent) {
                    const prefix = groups.get(parent)!.directory + '/';

                    name = folder.slice(prefix.length);
                }

                groups.set(id, { id, name, directory: folder, parent, members: [] });
            }

            groups.get(id)!.members.push(path);
            parent = id;
        }

        if (parent) {
            parentOf.set(node.id, parent);
        }
    }

    return { containers: [...groups.values()], parentOf };
}

function relationshipKind(sites: Dependency[]): MapEdge['kind'] {
    if (sites.every((site) => site.status === 'external')) {
        return 'external';
    }

    if (sites.every((site) => site.kind === 'type')) {
        return 'type';
    }

    if (sites.every((site) => site.form === 'dynamic')) {
        return 'dynamic';
    }

    return 'runtime';
}

function previewChildren(node: MapNode): void {
    if (node.category !== 'module' || !node.directory) {
        node.previews = node.members.slice(0, 3);

        return;
    }

    // A package overview shows immediate children, preserving their actual directory hierarchy.
    const folders = new Map<string, string[]>();
    const directFiles: string[] = [];

    for (const member of node.members) {
        const relative = member.slice(node.directory.length + 1);
        const separator = relative.indexOf('/');

        if (separator < 0) {
            directFiles.push(member);
            continue;
        }

        const directory = node.directory + '/' + relative.slice(0, separator);
        const members = folders.get(directory) ?? [];

        members.push(member);
        folders.set(directory, members);
    }

    node.previews = [...folders.keys(), ...directFiles].slice(0, 3);
    node.previewFolders = folders;
}

function connect(
    nodes: MapNode[],
    analysis: Analysis,
    options: MapOptions,
    cycles: Map<string, number>,
    semantic: SemanticCycles,
): ArchitectureMap {
    const ownerOf = new Map<string, string>();
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const lines = new Map(analysis.files.map((file) => [file.path, file.lines]));

    for (const node of nodes) {
        node.members.sort();
        previewChildren(node);
        for (const member of node.members) {
            ownerOf.set(member, node.id);
            node.lines += lines.get(member) ?? 0;
            node.cyclic ||= cycles.has(member);
        }
    }

    const pairs = new Map<string, MapEdge>();

    for (const site of analysis.edges) {
        if (site.status !== 'internal' && site.status !== 'external') {
            continue;
        }

        const semanticSource = semantic.sources.get(site);

        if (
            options.mode === 'cycles' &&
            !semanticSource &&
            cycles.get(site.from) !== cycles.get(site.to)
        ) {
            continue;
        }

        const target = targetMember(site);
        const from = ownerOf.get(semanticSource ?? site.from);
        const to = ownerOf.get(target);

        if (!from || !to) {
            continue;
        }

        if (from === to && (semanticSource ?? site.from) !== target) {
            byId.get(from)!.innerLinks++;
            continue;
        }

        const id = JSON.stringify([from, to]);
        let relationship = pairs.get(id);

        if (!relationship) {
            relationship = { id, from, to, sites: [], kind: 'runtime' };
            pairs.set(id, relationship);
            byId.get(from)!.outgoing++;
            byId.get(to)!.incoming++;
        }

        relationship.sites.push(site);
    }

    const edges = [...pairs.values()];

    for (const edge of edges) {
        edge.kind = relationshipKind(edge.sites);
    }

    return { nodes, edges, ownerOf, ...groupContainers(nodes, options.mode, cycles) };
}

export function buildMap(analysis: Analysis, options: MapOptions): ArchitectureMap {
    const cycles = new Map<string, number>();

    analysis.cycles.forEach((members, index) => {
        for (const path of members) {
            cycles.set(path, index);
        }
    });

    const semantic = projectSemanticCycles(analysis, options);
    let map = connect(
        projectNodes(analysis, options, NODE_LIMIT, semantic.nodes),
        analysis,
        options,
        cycles,
        semantic,
    );

    // Fewer overview cards also bound dense inter-module links without dropping any underlying source site.
    if (map.edges.length > EDGE_LIMIT) {
        map = connect(
            projectNodes(analysis, options, 8, semantic.nodes),
            analysis,
            options,
            cycles,
            semantic,
        );
    }

    return map;
}

export function tracePath(analysis: Analysis, start: string, end: string): string[] {
    const previous = new Map<string, string | undefined>([[start, undefined]]);
    const queue = [start];

    for (let index = 0; index < queue.length; index++) {
        const file = queue[index];

        if (file === end) {
            const route: string[] = [];
            let cursor: string | undefined = end;

            while (cursor !== undefined) {
                route.push(cursor);
                cursor = previous.get(cursor);
            }

            return route.reverse();
        }

        for (const target of analysis.outgoing[file] ?? []) {
            if (!previous.has(target)) {
                previous.set(target, file);
                queue.push(target);
            }
        }
    }

    return [];
}

export function memberLabel(member: string): string {
    if (member.startsWith(externalKey(''))) {
        return member.slice(externalKey('').length);
    }

    return basename(member);
}
