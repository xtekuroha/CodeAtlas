/** Iterative Kosaraju; a deep import chain does not consume the JavaScript call stack. */
export function cyclicComponents(
    paths: string[],
    out: Record<string, string[]>,
    incoming: Record<string, string[]>,
): string[][] {
    const visited = new Set<string>();
    const finish: string[] = [];

    for (const root of paths) {
        if (visited.has(root)) {
            continue;
        }

        const stack = [{ path: root, next: 0 }];

        visited.add(root);
        while (stack.length) {
            const current = stack[stack.length - 1];
            const next = out[current.path][current.next++];

            if (next === undefined) {
                finish.push(current.path);
                stack.pop();
            } else if (!visited.has(next)) {
                visited.add(next);
                stack.push({ path: next, next: 0 });
            }
        }
    }

    visited.clear();
    const cycles: string[][] = [];

    for (let i = finish.length - 1; i >= 0; i--) {
        const root = finish[i];

        if (visited.has(root)) {
            continue;
        }

        const group: string[] = [];
        const stack = [root];

        visited.add(root);
        while (stack.length) {
            const current = stack.pop()!;

            group.push(current);
            for (const path of incoming[current]) {
                if (!visited.has(path)) {
                    visited.add(path);
                    stack.push(path);
                }
            }
        }

        if (group.length > 1 || out[root].includes(root)) {
            cycles.push(group.sort());
        }
    }

    return cycles.sort((left, right) => left[0].localeCompare(right[0], 'en'));
}
