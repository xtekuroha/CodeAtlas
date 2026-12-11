import type { Analysis, Dependency, FileNode } from '../core/types';
import type { MapNode, MapOptions } from './types';

export const NODE_LIMIT = 28;
export const EDGE_LIMIT = 80;
export const externalKey = (name: string): string => `\u0000package:${name}`;
export function targetMember(site: Dependency): string {
    if (site.status === 'external') {
        return externalKey(site.to);
    }

    if (site.targetKind && site.targetKind !== 'file') {
        return '\u0000entity:' + site.targetKind + ':' + site.to;
    }

    return site.to;
}

export const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
export const parentDir = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

function groupNode(id: string, label: string, directory: string, members: string[]): MapNode {
    return {
        id,
        label,
        directory,
        members,
        category: 'module',
        previews: [],
        incoming: 0,
        outgoing: 0,
        innerLinks: 0,
        lines: 0,
        cyclic: false,
        explicit: false,
    };
}

function fileNode(file: FileNode): MapNode {
    const node = groupNode('file:' + file.path, basename(file.path), parentDir(file.path), [file.path]);

    node.category = 'file';
    node.file = file;

    return node;
}

export function commonDirectory(paths: string[]): string {
    if (paths.length === 0) {
        return '';
    }

    const parts = parentDir(paths[0]).split('/').filter(Boolean);
    let common = parts.length;

    for (const path of paths.slice(1)) {
        const directories = parentDir(path).split('/');
        let index = 0;

        while (index < common && directories[index] === parts[index]) {
            index++;
        }

        common = index;
        if (common === 0) {
            break;
        }
    }

    return parts.slice(0, common).join('/');
}

function splitIntoRanges(nodes: MapNode[], limit: number): MapNode[] {
    const result: MapNode[] = [];
    const size = Math.ceil(nodes.length / limit);

    for (let index = 0; index < nodes.length; index += size) {
        const chunk = nodes.slice(index, index + size);

        if (chunk.length === 1) {
            result.push(chunk[0]);
            continue;
        }

        const members = chunk.flatMap((node) => node.members);
        const first = chunk[0].label;
        const last = chunk[chunk.length - 1].label;
        const bucket = groupNode('range:' + chunk[0].id, first + ' … ' + last, '', members);

        bucket.category = 'range';
        result.push(bucket);
    }

    return result;
}

function visibleFiles(analysis: Analysis, options: MapOptions): FileNode[] {
    let neighborhood: Set<string> | undefined;

    if (options.mode === 'focus') {
        if (!options.selected) {
            return [];
        }

        neighborhood = new Set([
            options.selected,
            ...(analysis.incoming[options.selected] ?? []),
            ...(analysis.outgoing[options.selected] ?? []),
        ]);
    }

    const cyclicFiles = options.mode === 'cycles' ? new Set(analysis.cycles.flat()) : undefined;

    return analysis.files.filter((file) => {
        return (
            options.visiblePaths.has(file.path) &&
            (!options.scope || options.scope.has(file.path)) &&
            (!neighborhood || neighborhood.has(file.path)) &&
            (!cyclicFiles || cyclicFiles.has(file.path))
        );
    });
}

function foldedDirectory(path: string, folded: ReadonlySet<string>): string | undefined {
    let separator = path.indexOf('/');

    while (separator !== -1) {
        const ancestor = path.slice(0, separator);

        if (folded.has(ancestor)) {
            return ancestor;
        }

        separator = path.indexOf('/', separator + 1);
    }

    return undefined;
}

function architectureFolder(path: string, common: string, splitSource: boolean): string | undefined {
    const relative = common ? path.slice(common.length + 1) : path;
    const parts = relative.split('/');

    if (parts.length === 1) {
        return undefined;
    }

    let depth = 1;

    if (splitSource && parts[0] === 'src' && parts.length > 2) {
        depth = 2;
    }

    const folder = parts.slice(0, depth).join('/');

    return common ? common + '/' + folder : folder;
}

export function projectNodes(
    analysis: Analysis,
    options: MapOptions,
    limit: number,
    semanticNodes: MapNode[] = [],
): MapNode[] {
    const files = visibleFiles(analysis, options);
    const paths = files.map((file) => file.path);
    const common = commonDirectory(paths);
    const grouping = options.mode === 'architecture' || files.length > limit;
    const sourceChildren = new Set<string>();
    const anchors = new Set<string>();

    if (files.length > limit && options.mode !== 'architecture') {
        const ranked = files.map((file) => ({
            path: file.path,
            degree:
                (analysis.incoming[file.path]?.length ?? 0) +
                (analysis.outgoing[file.path]?.length ?? 0),
        }));

        ranked.sort(
            (left, right) => right.degree - left.degree || left.path.localeCompare(right.path, 'en'),
        );
        if (options.selected) {
            anchors.add(options.selected);
        }

        for (const file of ranked.slice(0, Math.min(7, Math.floor(limit / 3)))) {
            if (file.degree > 0) {
                anchors.add(file.path);
            }
        }
    }

    if (!common && grouping) {
        for (const path of paths) {
            const segments = path.split('/');

            if (segments[0] === 'src' && segments.length > 2) {
                sourceChildren.add(segments[1]);
            }
        }
    }

    const groups = new Map<string, MapNode>();

    for (const file of files) {
        const folded = foldedDirectory(file.path, options.collapsed);
        const automatic =
            grouping && !anchors.has(file.path)
                ? architectureFolder(file.path, common, sourceChildren.size >= 2 && !options.scope)
                : undefined;
        const directory = folded ?? automatic;

        if (!directory) {
            const node = fileNode(file);

            groups.set(node.id, node);
            continue;
        }

        const id = 'module:' + directory;
        let group = groups.get(id);

        if (!group) {
            group = groupNode(id, basename(directory), directory, []);
            group.explicit = Boolean(folded);
            groups.set(id, group);
        }

        group.members.push(file.path);
    }

    let entries = [...groups.values()];
    const loose = entries.filter((node) => node.category === 'file');

    if (options.mode === 'architecture' && loose.length > 1 && loose.length < entries.length) {
        const members = loose.map((node) => node.members[0]);
        const rootFiles = groupNode('loose:' + common, common || 'Project files', common, members);

        entries = entries.filter((node) => node.category !== 'file');
        entries.push(rootFiles);
    }

    entries.push(...semanticNodes.map((node) => ({ ...node })));
    const localFiles = new Set(paths);
    const entities = new Map<string, MapNode>();

    if (options.mode !== 'cycles') {
        for (const site of analysis.edges) {
            if (site.status !== 'internal' || !site.targetKind || site.targetKind === 'file') {
                continue;
            }

            const member = targetMember(site);

            if (!localFiles.has(site.from) && !options.scope?.has(member)) {
                continue;
            }

            if (entities.has(member)) {
                continue;
            }

            const node = groupNode('entity:' + member, site.to, '', [member]);

            node.category = 'entity';
            node.targetKind = site.targetKind;
            node.definitions = site.members ?? [];
            entities.set(member, node);
        }

        entries.push(...entities.values());
    }

    if (options.showExternal && options.mode !== 'cycles') {
        const local = new Set(paths);
        const packages = new Set<string>();

        for (const edge of analysis.edges) {
            if (edge.status !== 'external' || !options.visiblePaths.has(edge.from)) {
                continue;
            }

            if (options.mode === 'focus' && edge.from !== options.selected) {
                continue;
            }

            const member = externalKey(edge.to);

            if (options.scope && !options.scope.has(member) && !local.has(edge.from)) {
                continue;
            }

            packages.add(edge.to);
        }

        const externalNodes = [...packages].sort().map((name) => {
            const node = groupNode('external:' + name, name, '', [externalKey(name)]);

            node.category = 'external';

            return node;
        });

        if (externalNodes.length > 4 && files.length > 0) {
            const bucket = groupNode(
                'external-group',
                'External packages',
                '',
                externalNodes.flatMap((node) => node.members),
            );

            bucket.category = 'range';
            entries.push(bucket);
        } else {
            entries.push(...externalNodes);
        }
    }

    entries.sort((left, right) => left.id.localeCompare(right.id, 'en'));
    if (entries.length > limit) {
        const pinned = entries.filter(
            (node) => node.category === 'file' && anchors.has(node.members[0]),
        );

        if (pinned.length > 0) {
            const other = entries.filter((node) => !pinned.includes(node));

            return [...pinned, ...splitIntoRanges(other, Math.min(8, limit - pinned.length))];
        }

        return splitIntoRanges(entries, Math.min(8, limit));
    }

    return entries;
}
