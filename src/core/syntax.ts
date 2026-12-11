import type { Node } from 'web-tree-sitter';

import type { ModuleSite } from './plugin';

export function descendants(root: Node, types: ReadonlySet<string>): Node[] {
    const matches: Node[] = [];
    const pending = [root];

    while (pending.length > 0) {
        const node = pending.pop()!;

        if (types.has(node.type)) {
            matches.push(node);
        }

        for (let index = node.namedChildCount - 1; index >= 0; index--) {
            const child = node.namedChild(index);

            if (child) {
                pending.push(child);
            }
        }
    }

    return matches;
}

export function moduleSite(node: Node, specifier: string, form: string): ModuleSite {
    const expression = node.text.trimEnd();
    const firstLine = node.startPosition.row + 1;

    return {
        specifier,
        form,
        expression,
        line: firstLine,
        endLine: firstLine + Math.max(0, physicalLines(expression) - 1),
        kind: 'runtime',
    };
}

export function physicalLines(source: string): number {
    if (source.length === 0) {
        return 0;
    }

    const separators = /\r\n|[\r\n\u2028\u2029]/g;
    let count = 0;
    let end = 0;

    for (const match of source.matchAll(separators)) {
        count++;
        end = match.index + match[0].length;
    }

    return end === source.length ? count : count + 1;
}
