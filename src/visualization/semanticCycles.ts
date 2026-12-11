import type { Analysis, Dependency } from '../core/types';
import { targetMember } from './projection';
import type { MapNode, MapOptions } from './types';

export interface SemanticCycles {
    nodes: MapNode[];
    sources: Map<Dependency, string>;
}

export function projectSemanticCycles(analysis: Analysis, options: MapOptions): SemanticCycles {
    const sources = new Map<Dependency, string>();

    if (options.mode !== 'cycles' || !analysis.groupCycles?.length) {
        return { nodes: [], sources };
    }

    const groups = new Map<string, string>();

    for (const [index, group] of analysis.groupCycles.entries()) {
        const label = group.kind.charAt(0).toUpperCase() + group.kind.slice(1) + ' cycle ' + (index + 1);

        for (const name of group.names) {
            groups.set('\u0000entity:' + group.kind + ':' + name, label);
        }
    }

    const nodes = new Map<string, MapNode>();
    const ownerInGroup = new Map<string, string | undefined>();

    for (const site of analysis.edges) {
        const target = targetMember(site);
        const group = groups.get(target);

        if (!group || site.status !== 'internal' || !site.members || nodes.has(target)) {
            continue;
        }

        const definitions = site.members;

        nodes.set(target, {
            id: 'entity:' + target,
            category: 'entity',
            label: site.to,
            directory: '',
            members: [target],
            definitions,
            targetKind: site.targetKind,
            cycleGroup: group,
            previews: [],
            incoming: 0,
            outgoing: 0,
            innerLinks: 0,
            lines: 0,
            cyclic: true,
            explicit: false,
        });
        for (const file of definitions) {
            const key = group + '\u0000' + file;

            // A file can declare more than one namespace; only an unambiguous owner
            // within this component can be used as the source of a package-level arrow.
            if (ownerInGroup.has(key) && ownerInGroup.get(key) !== target) {
                ownerInGroup.set(key, undefined);
            } else {
                ownerInGroup.set(key, target);
            }
        }
    }

    for (const site of analysis.edges) {
        if (site.status !== 'internal' || !options.visiblePaths.has(site.from)) {
            continue;
        }

        const group = groups.get(targetMember(site));
        const source = group && ownerInGroup.get(group + '\u0000' + site.from);

        if (source) {
            sources.set(site, source);
        }
    }

    const visible = [...nodes.values()].filter((node) => {
        if (!node.definitions?.some((path) => options.visiblePaths.has(path))) {
            return false;
        }

        return (
            !options.scope ||
            options.scope.has(node.members[0]) ||
            node.definitions.some((path) => options.scope?.has(path))
        );
    });

    return { nodes: visible, sources };
}
