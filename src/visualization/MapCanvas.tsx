import { Folder } from 'lucide-react';
import type { ReactElement } from 'react';
import { useId, useMemo } from 'react';

import { MapCard } from './MapCard';
import type { ArchitectureMap, ColorMode, MapEdge, MapNode, PlacedMap, Point, Theme } from './types';
import { useCamera } from './useCamera';
import type { Size } from './viewport';

export function svgRoute(points: Point[]): string {
    if (points.length === 0) {
        return '';
    }

    const parts = ['M', String(points[0].x), String(points[0].y)];

    for (let index = 1; index < points.length - 1; index++) {
        const previous = points[index - 1];
        const corner = points[index];
        const next = points[index + 1];
        const before = Math.hypot(previous.x - corner.x, previous.y - corner.y);
        const after = Math.hypot(next.x - corner.x, next.y - corner.y);

        if (!before || !after) {
            continue;
        }

        const radius = Math.min(7, before / 2, after / 2);

        parts.push(
            'L',
            String(corner.x + ((previous.x - corner.x) * radius) / before),
            String(corner.y + ((previous.y - corner.y) * radius) / before),
        );
        parts.push(
            'Q',
            String(corner.x),
            String(corner.y),
            String(corner.x + ((next.x - corner.x) * radius) / after),
            String(corner.y + ((next.y - corner.y) * radius) / after),
        );
    }

    const end = points[points.length - 1];

    parts.push('L', String(end.x), String(end.y));

    return parts.join(' ');
}

interface CanvasProps {
    map: ArchitectureMap;
    layout: PlacedMap;
    size: Size;
    theme: Theme;
    colorMode: ColorMode;
    selected: string | null;
    route: string[];
    activeEdge?: string;
    activate: (node: MapNode) => void;
    selectFile: (path: string) => void;
    inspectEdge: (edge: MapEdge) => void;
    openFolder: (directory: string, members: string[]) => void;
    focusToken: number;
    resetToken: number;
    zoom: { tick: number; direction: 1 | -1 };
}

export function MapCanvas(props: CanvasProps): ReactElement {
    const { map, layout, size, selected, route, activeEdge } = props;
    const selectedId = selected ? map.ownerOf.get(selected) : undefined;
    const { svg, camera, moved, pointerDown, pointerMove, pointerUp } = useCamera({
        size,
        layout,
        selected: selectedId ? layout.nodes[selectedId] : undefined,
        zoom: props.zoom,
        resetToken: props.resetToken,
        focusToken: props.focusToken,
    });
    const arrow = useId().replace(/:/g, '');
    const appearance = useMemo(() => {
        const neighbors = new Set<string>();
        const routeIds = route.map((path) => map.ownerOf.get(path));
        const activePairs = new Set<string>();

        for (let index = 1; index < routeIds.length; index++) {
            activePairs.add(JSON.stringify([routeIds[index - 1], routeIds[index]]));
        }

        const edgeClasses = new Map<string, string>();

        for (const edge of map.edges) {
            let style = 'neutral';

            if (edge.from === selectedId) {
                neighbors.add(edge.to);
                style = 'outbound';
            }

            if (edge.to === selectedId) {
                neighbors.add(edge.from);
                style = 'inbound';
            }

            if (activePairs.has(edge.id) || edge.id === activeEdge) {
                style = 'traced';
            }

            edgeClasses.set(edge.id, style);
        }

        return { neighbors, edgeClasses, routeIds: new Set(routeIds) };
    }, [map, route, selectedId, activeEdge]);

    const routes = useMemo(() => new Map(layout.edges.map((edge) => [edge.id, edge])), [layout]);

    return (
        <svg
            ref={svg}
            className="map-canvas"
            width="100%"
            height="100%"
            aria-label="Directed architecture map"
            data-renderer="elk-svg"
            data-map-detail={camera.scale < 0.56 ? 'overview' : 'detail'}
            data-map-scale={camera.scale.toFixed(3)}
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerUp}
            onPointerCancel={pointerUp}
            onClickCapture={(event) => {
                if (moved.current) {
                    event.stopPropagation();
                }
            }}
        >
            <defs>
                {['neutral', 'outbound', 'inbound', 'traced'].map((style) => (
                    <marker
                        key={style}
                        id={arrow + style}
                        refX="8"
                        refY="4"
                        markerWidth="8"
                        markerHeight="8"
                        orient="auto"
                        markerUnits="userSpaceOnUse"
                    >
                        <path className={'map-arrow ' + style} d="M0 0 L8 4 L0 8 Z" />
                    </marker>
                ))}
            </defs>
            <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.scale})`}>
                {map.containers.map((container) => {
                    const box = layout.containers[container.id];

                    if (!box) {
                        return null;
                    }

                    return (
                        <g
                            key={container.id}
                            data-map-container={container.directory}
                            transform={`translate(${box.x} ${box.y})`}
                        >
                            <rect
                                className="map-container-box"
                                data-nested={!!container.parent}
                                width={box.width}
                                height={box.height}
                                rx="8"
                            />
                            <g
                                className="map-container-label"
                                role="button"
                                tabIndex={0}
                                aria-label={'Explore ' + container.directory}
                                onClick={() => props.openFolder(container.directory, container.members)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                        props.openFolder(container.directory, container.members);
                                    }
                                }}
                            >
                                <Folder size={13} x="11" y="9" />
                                <text x="30" y="20">
                                    {container.name}
                                </text>
                            </g>
                        </g>
                    );
                })}
                {map.edges.map((edge) => {
                    const geometry = routes.get(edge.id);

                    if (!geometry) {
                        return null;
                    }

                    const style = appearance.edgeClasses.get(edge.id) ?? 'neutral';
                    const path = svgRoute(geometry.points);
                    const first = edge.sites[0];
                    const expression = first.expression ?? first.specifier;
                    const caption = first.from + ':' + first.line + ' · ' + expression;

                    return (
                        <g
                            key={edge.id}
                            role="button"
                            tabIndex={0}
                            data-map-edge={edge.id}
                            data-edge-kind={edge.kind}
                            aria-label={'Inspect ' + edge.sites.length + ' reference(s): ' + caption}
                            className={'map-edge ' + style + ' ' + edge.kind}
                            onClick={() => props.inspectEdge(edge)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    props.inspectEdge(edge);
                                }
                            }}
                        >
                            <title>{caption}</title>
                            <path className="map-edge-hit" d={path} />
                            <path
                                className="map-edge-line"
                                d={path}
                                markerEnd={'url(#' + arrow + style + ')'}
                            />
                            {edge.sites.length > 1 && (
                                <g
                                    className="map-edge-count"
                                    transform={`translate(${geometry.caption.x} ${geometry.caption.y})`}
                                >
                                    <rect x="-10" y="-8" width="20" height="16" rx="4" />
                                    <text textAnchor="middle" y="4">
                                        {edge.sites.length}
                                    </text>
                                </g>
                            )}
                        </g>
                    );
                })}
                {map.nodes.map((node) => (
                    <MapCard
                        key={node.id}
                        node={node}
                        box={layout.nodes[node.id]}
                        scale={camera.scale}
                        theme={props.theme}
                        colorMode={props.colorMode}
                        selected={selected}
                        muted={
                            !!selectedId &&
                            node.id !== selectedId &&
                            !appearance.neighbors.has(node.id) &&
                            !appearance.routeIds.has(node.id)
                        }
                        routed={appearance.routeIds.has(node.id)}
                        activate={props.activate}
                        chooseFile={props.selectFile}
                        exploreFolder={props.openFolder}
                    />
                ))}
            </g>
        </svg>
    );
}
