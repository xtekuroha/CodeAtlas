import type { Analysis, Lang } from './types';

interface FileDegree {
    path: string;
    incoming: number;
    outgoing: number;
}

export interface ArchitectureSummary {
    languages: Record<Lang, number>;
    entryCandidates: string[];
    topIncoming: FileDegree[];
    topOutgoing: FileDegree[];
    internalSites: number;
    externalSites: number;
    unresolvedSites: number;
    ambiguousSites: number;
    dynamicSites: number;
    externalPackages: string[];
}

export function summarize(graph: Analysis): ArchitectureSummary {
    const languages: Record<Lang, number> = {};
    const entryCandidates: string[] = [];
    const degrees = graph.files.map((file) => {
        languages[file.language] = (languages[file.language] ?? 0) + 1;
        const incoming = graph.incoming[file.path].length;
        const outgoing = graph.outgoing[file.path].length;

        if (!incoming) {
            entryCandidates.push(file.path);
        }

        return { path: file.path, incoming, outgoing };
    });
    const ranked = (key: 'incoming' | 'outgoing') =>
        [...degrees].sort(
            (left, right) => right[key] - left[key] || left.path.localeCompare(right.path, 'en'),
        );
    const externalPackages = new Set<string>();
    let internalSites = 0;
    let externalSites = 0;
    let unresolvedSites = 0;
    let ambiguousSites = 0;
    let dynamicSites = 0;

    for (const edge of graph.edges) {
        if (edge.status === 'internal') {
            internalSites++;
        } else if (edge.status === 'external') {
            externalSites++;
            externalPackages.add(edge.to);
        } else if (edge.status === 'ambiguous') {
            ambiguousSites++;
        } else if (edge.status === 'dynamic') {
            dynamicSites++;
        } else {
            unresolvedSites++;
        }
    }

    return {
        languages,
        entryCandidates,
        topIncoming: ranked('incoming'),
        topOutgoing: ranked('outgoing'),
        internalSites,
        externalSites,
        unresolvedSites,
        ambiguousSites,
        dynamicSites,
        externalPackages: [...externalPackages].sort(),
    };
}
