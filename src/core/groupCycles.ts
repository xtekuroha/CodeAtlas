import { cyclicComponents } from './scc';
import type { Dependency, GroupCycle } from './types';

interface Group {
    id: string;
    name: string;
    kind: string;
    files: string[];
}

export function groupCycles(edges: Dependency[]): GroupCycle[] {
    const groups = new Map<string, Group>();
    const owners = new Map<string, Set<Group>>();
    const imports: Array<{ source: string; destination: Group }> = [];

    for (const edge of edges) {
        if (
            edge.status !== 'internal' ||
            !edge.targetKind ||
            edge.targetKind === 'file' ||
            !edge.members?.length
        ) {
            continue;
        }

        // Two independent workspace modules can use the same qualified name.
        const members = [...new Set(edge.members)].sort();
        const id = JSON.stringify([edge.targetKind, edge.to, members]);
        let group = groups.get(id);

        if (!group) {
            group = { id, name: edge.to, kind: edge.targetKind, files: members };
            groups.set(id, group);

            for (const member of members) {
                const memberships = owners.get(member) ?? new Set<Group>();

                memberships.add(group);
                owners.set(member, memberships);
            }
        }

        imports.push({ source: edge.from, destination: group });
    }

    const outgoing: Record<string, string[]> = Object.create(null);
    const incoming: Record<string, string[]> = Object.create(null);

    for (const id of groups.keys()) {
        outgoing[id] = [];
        incoming[id] = [];
    }

    for (const { source, destination } of imports) {
        for (const origin of owners.get(source) ?? []) {
            // Accessing the containing namespace is not evidence of an inter-module cycle.
            if (origin.kind === destination.kind && origin.id !== destination.id) {
                outgoing[origin.id].push(destination.id);
                incoming[destination.id].push(origin.id);
            }
        }
    }

    const components = cyclicComponents([...groups.keys()], outgoing, incoming);

    return components.map((component) => {
        const participants = component.map((id) => groups.get(id)!);
        const files = new Set(participants.flatMap((group) => group.files));

        return {
            kind: participants[0].kind,
            names: participants.map((group) => group.name).sort(),
            files: [...files].sort(),
        };
    });
}
