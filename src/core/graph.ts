import { groupCycles } from './groupCycles';
import { cyclicComponents } from './scc';
import type { Analysis, Dependency, FileNode } from './types';

export function buildGraph(files: FileNode[], edges: Dependency[]): Analysis {
    const paths = files.map((file) => file.path);
    const inward = new Map(paths.map((path) => [path, new Set<string>()]));
    const outward = new Map(paths.map((path) => [path, new Set<string>()]));

    for (const edge of edges) {
        if (edge.status !== 'internal' || (edge.targetKind && edge.targetKind !== 'file')) {
            continue;
        }

        inward.get(edge.to)!.add(edge.from);
        outward.get(edge.from)!.add(edge.to);
    }

    const adjacent = (map: Map<string, Set<string>>) =>
        Object.fromEntries([...map].map(([key, value]) => [key, [...value].sort()]));
    const incoming = adjacent(inward);
    const outgoing = adjacent(outward);

    return {
        files,
        edges,
        cycles: cyclicComponents(paths, outgoing, incoming),
        groupCycles: groupCycles(edges),
        incoming,
        outgoing,
        totalLines: files.reduce((total, file) => total + file.lines, 0),
    };
}
