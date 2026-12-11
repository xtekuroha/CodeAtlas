import { arrange, createEngine } from './elk';
import type { ArchitectureMap, Direction, LayoutInput, MapNode, PlacedMap } from './types';

export function cardSize(node: MapNode): { width: number; height: number } {
    if (node.category === 'file' || node.category === 'external' || node.category === 'entity') {
        return { width: 194, height: 67 };
    }

    const rows = node.previews.length;

    return { width: 205, height: 68 + rows * 24 };
}

export function layoutInput(map: ArchitectureMap): LayoutInput {
    return {
        nodes: map.nodes.map((node) => ({
            id: node.id,
            parent: map.parentOf.get(node.id),
            ...cardSize(node),
        })),
        containers: map.containers.map(({ id, parent }) => ({ id, parent })),
        edges: map.edges.map((edge) => ({
            id: edge.id,
            from: edge.from,
            to: edge.to,
            count: edge.sites.length,
        })),
    };
}

export async function layoutMap(
    map: ArchitectureMap,
    direction: Direction = 'RIGHT',
): Promise<PlacedMap> {
    const engine = await createEngine();

    try {
        return await arrange(engine, layoutInput(map), direction);
    } finally {
        if (!(import.meta.env?.SSR ?? typeof window === 'undefined')) {
            engine.terminateWorker();
        }
    }
}
