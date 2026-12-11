import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';

import type { Box, Direction, LayoutInput, PlacedMap, Point, RoutedEdge } from './types';

export async function createEngine(onFailure?: () => void): Promise<ELK> {
    if (import.meta.env?.SSR ?? typeof window === 'undefined') {
        const { default: Constructor } = await import('elkjs/lib/elk.bundled.js');

        return new Constructor();
    }

    const [{ default: Constructor }, { default: url }] = await Promise.all([
        import('elkjs/lib/elk-api.js'),
        import('elkjs/lib/elk-worker.min.js?url'),
    ]);

    // ELK's published worker is a classic script with its own message protocol.
    // Loading it unchanged also preserves its global scope in optimized builds.
    return new Constructor({
        workerFactory: () => {
            const worker = new Worker(url);

            if (onFailure) {
                worker.addEventListener('error', onFailure, { once: true });
            }

            return worker;
        },
    });
}

function bounds(shape: ElkNode): Box {
    return { x: shape.x ?? 0, y: shape.y ?? 0, width: shape.width ?? 0, height: shape.height ?? 0 };
}

function edgeRoute(edge: ElkExtendedEdge): RoutedEdge | undefined {
    const section = edge.sections?.[0];

    if (!section) {
        return undefined;
    }

    const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
    let longest = -1;
    let caption: Point = points[0];

    for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1];
        const point = points[index];
        const length = Math.hypot(point.x - previous.x, point.y - previous.y);

        if (length > longest) {
            longest = length;
            caption = { x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2 };
        }
    }

    return { id: edge.id, points, caption };
}

export async function arrange(
    engine: ELK,
    input: LayoutInput,
    direction: Direction,
): Promise<PlacedMap> {
    const started = performance.now();
    const root: ElkNode = {
        id: 'atlas-root',
        children: [],
        edges: input.edges.map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] })),
        layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': direction,
            'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
            'elk.edgeRouting': 'ORTHOGONAL',
            'elk.padding': '[top=12,left=12,bottom=12,right=12]',
            'elk.spacing.nodeNode': '32',
            'elk.spacing.componentComponent': '28',
            'elk.layered.spacing.nodeNodeBetweenLayers': '48',
            'elk.layered.spacing.edgeNodeBetweenLayers': '13',
            'elk.layered.spacing.edgeEdgeBetweenLayers': '9',
            'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
            'elk.randomSeed': '1',
            'elk.json.shapeCoords': 'ROOT',
            'elk.json.edgeCoords': 'ROOT',
        },
    };

    const containers = new Map<string, ElkNode>();

    for (const container of input.containers) {
        containers.set(container.id, {
            id: container.id,
            children: [],
            layoutOptions: { 'elk.padding': '[top=32,left=14,bottom=14,right=14]' },
        });
    }

    for (const container of input.containers) {
        const parent = containers.get(container.parent ?? '') ?? root;

        parent.children!.push(containers.get(container.id)!);
    }

    for (const node of input.nodes) {
        const parent = containers.get(node.parent ?? '') ?? root;

        parent.children!.push({ id: node.id, width: node.width, height: node.height });
    }

    const layout = await engine.layout(root);
    const result: PlacedMap = {
        width: layout.width ?? 1,
        height: layout.height ?? 1,
        nodes: Object.create(null),
        containers: Object.create(null),
        edges: [],
        milliseconds: 0,
    };

    function collect(element: ElkNode): void {
        for (const edge of element.edges ?? []) {
            const route = edgeRoute(edge);

            if (route) {
                result.edges.push(route);
            }
        }

        for (const child of element.children ?? []) {
            const target = containers.has(child.id) ? result.containers : result.nodes;

            target[child.id] = bounds(child);
            collect(child);
        }
    }

    collect(layout);
    result.milliseconds = performance.now() - started;

    return result;
}
