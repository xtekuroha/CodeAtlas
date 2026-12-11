import './graph.css';

import { ArrowLeft, ChevronRight, Folder, LoaderCircle, Network, Route } from 'lucide-react';
import type { ReactElement } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { MapCanvas } from './MapCanvas';
import { EdgeEvidence, EntityDetails, TracePanel } from './MapPanels';
import { buildMap } from './model';
import type { GraphViewProps, MapNode } from './types';
import { useSize } from './useCamera';
import { useMapLayout } from './useMapLayout';

export type { GraphViewProps } from './types';

interface Scope {
    name: string;
    members: ReadonlySet<string>;
}

export function GraphView(props: GraphViewProps): ReactElement {
    const { analysis, selected, collapsed, visiblePaths, showExternal, onSelect, onSource, onExpand } =
        props;
    const mode = props.isolated ? 'focus' : (props.mode ?? 'architecture');
    const [scopes, setScopes] = useState<Scope[]>([]);
    const [activeEdge, setActiveEdge] = useState<string>();
    const [activeEntity, setActiveEntity] = useState<string>();
    const [traceOpen, setTraceOpen] = useState(false);
    const [route, setRoute] = useState<string[]>([]);
    const host = useRef<HTMLDivElement>(null);
    const size = useSize(host);
    const scope = scopes.at(-1)?.members;
    const focusSelection = mode === 'focus' ? selected : null;
    const map = useMemo(
        () =>
            buildMap(analysis, {
                mode,
                visiblePaths,
                selected: focusSelection,
                collapsed,
                showExternal,
                scope,
            }),
        [analysis, mode, visiblePaths, focusSelection, collapsed, showExternal, scope],
    );
    const direction = size.width < 540 ? 'DOWN' : 'RIGHT';
    const computed = useMapLayout(map, direction, props.onLayout);

    function closeDetails(): void {
        setActiveEdge(undefined);
        setActiveEntity(undefined);
        setTraceOpen(false);
        setRoute([]);
    }

    useEffect(() => {
        setScopes([]);
        closeDetails();
    }, [mode, analysis, visiblePaths]);

    useEffect(() => {
        setTraceOpen(false);
        setRoute([]);
    }, [selected]);

    const lastFocus = useRef(props.focusToken);
    const revealing = useRef(false);
    const [cameraFocus, setCameraFocus] = useState(0);

    useEffect(() => {
        if (lastFocus.current !== props.focusToken) {
            lastFocus.current = props.focusToken;
            revealing.current = true;
        }

        if (!revealing.current || !selected) {
            return;
        }

        if (scope && !scope.has(selected)) {
            setScopes([]);

            return;
        }

        const owner = map.nodes.find((node) => node.id === map.ownerOf.get(selected));

        if (!owner) {
            revealing.current = false;

            return;
        }

        if (owner.category === 'module' || owner.category === 'range') {
            if (owner.explicit) {
                onExpand(owner.directory);
            }

            if (!scope || owner.members.length < scope.size) {
                setScopes((previous) => [
                    ...previous,
                    { name: owner.directory || owner.label, members: new Set(owner.members) },
                ]);

                return;
            }
        }

        if (!computed?.layout) {
            return;
        }

        revealing.current = false;
        setCameraFocus((previous) => previous + 1);
    }, [props.focusToken, scope, selected, map, computed, onExpand]);

    function explore(name: string, members: string[]): void {
        closeDetails();
        if (scope && members.length === scope.size && members.every((member) => scope.has(member))) {
            return;
        }

        setScopes((previous) => [...previous, { name, members: new Set(members) }]);
    }

    function choose(path: string): void {
        closeDetails();
        if (scope && !scope.has(path)) {
            setScopes([]);
        }

        onSelect(path);
    }

    function activate(node: MapNode): void {
        if (node.category === 'file') {
            choose(node.members[0]);

            return;
        }

        if (node.category === 'external' || node.category === 'entity') {
            closeDetails();
            setActiveEntity(node.id);

            return;
        }

        if (node.explicit) {
            onExpand(node.directory);
        }

        explore(node.directory || node.label, node.members);
    }

    const edge = map.edges.find((candidate) => candidate.id === activeEdge);
    const entity = map.nodes.find((candidate) => candidate.id === activeEntity);
    let emptyTitle = 'No matching files';
    let emptyDetail = 'Adjust the file filters or return to the parent module.';

    if (mode === 'focus' && !selected) {
        emptyTitle = 'Choose a starting file';
        emptyDetail = 'Select a file in the explorer to inspect its direct dependencies.';
    }

    if (mode === 'cycles') {
        emptyTitle = 'No cyclic dependencies in this view';
        emptyDetail = 'Only files in the same strongly connected component appear here.';
    }

    return (
        <div
            ref={host}
            className="atlas-graph"
            data-graph-mode={mode}
            data-graph-nodes={map.nodes.length}
            data-graph-edges={map.edges.length}
            data-layout-ms={computed?.layout?.milliseconds.toFixed(2)}
            data-theme={props.theme}
        >
            {map.nodes.length === 0 ? (
                <div className="map-message">
                    <Network size={24} />
                    <h3>{emptyTitle}</h3>
                    <p>{emptyDetail}</p>
                </div>
            ) : null}
            {map.nodes.length > 0 && !computed && (
                <div className="map-message" role="status">
                    <LoaderCircle className="map-spinning" size={20} />
                    Arranging modules…
                </div>
            )}
            {computed?.error && (
                <div className="map-message" role="alert">
                    {computed.error}
                </div>
            )}
            {computed?.layout && map.nodes.length > 0 && (
                <MapCanvas
                    map={map}
                    layout={computed.layout}
                    size={size}
                    selected={selected}
                    theme={props.theme}
                    colorMode={props.colorMode}
                    activate={activate}
                    selectFile={choose}
                    inspectEdge={(relationship) => {
                        closeDetails();
                        setActiveEdge(relationship.id);
                    }}
                    openFolder={explore}
                    route={route}
                    activeEdge={activeEdge}
                    focusToken={cameraFocus}
                    resetToken={props.resetToken}
                    zoom={props.zoom}
                />
            )}
            {scopes.length > 0 && (
                <nav className="map-breadcrumbs" aria-label="Map module path">
                    <button
                        title="Back to parent module"
                        onClick={() => {
                            closeDetails();
                            setScopes((previous) => previous.slice(0, -1));
                        }}
                    >
                        <ArrowLeft size={14} />
                    </button>
                    <button
                        onClick={() => {
                            closeDetails();
                            setScopes([]);
                        }}
                    >
                        Project
                    </button>
                    <ChevronRight size={12} />
                    <span>
                        <Folder size={13} />
                        {scopes.at(-1)?.name}
                    </span>
                </nav>
            )}
            {selected && !traceOpen && !edge && !entity && (
                <button
                    className="map-trace-trigger"
                    onClick={() => {
                        closeDetails();
                        setTraceOpen(true);
                    }}
                >
                    <Route size={14} />
                    Trace path
                </button>
            )}
            {edge && (
                <EdgeEvidence
                    key={edge.id}
                    edge={edge}
                    map={map}
                    close={closeDetails}
                    source={(path, line) => {
                        closeDetails();
                        if (onSource) {
                            onSource(path, line);
                        } else {
                            choose(path);
                        }
                    }}
                />
            )}
            {entity && (
                <EntityDetails
                    key={entity.id}
                    node={entity}
                    analysis={analysis}
                    choose={choose}
                    close={closeDetails}
                />
            )}
            {traceOpen && selected && (
                <TracePanel
                    key={selected}
                    selected={selected}
                    analysis={analysis}
                    route={route}
                    setRoute={setRoute}
                    choose={choose}
                    close={closeDetails}
                />
            )}
        </div>
    );
}
