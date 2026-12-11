import {
    ArrowDown,
    ArrowUpRight,
    CornerDownRight,
    FileCode2,
    GitPullRequest,
    Route,
    X,
} from 'lucide-react';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import type { Analysis } from '../core/types';
import { tracePath } from './model';
import type { ArchitectureMap, MapEdge, MapNode } from './types';

interface EvidenceProps {
    map: ArchitectureMap;
    edge: MapEdge;
    source: (path: string, line: number) => void;
    close: () => void;
}

export function EdgeEvidence({ map, edge, source, close }: EvidenceProps): ReactElement {
    const [page, setPage] = useState(0);
    const pageSize = 12;
    const start = map.nodes.find((node) => node.id === edge.from)?.label;
    const end = map.nodes.find((node) => node.id === edge.to)?.label;
    const pageCount = Math.ceil(edge.sites.length / pageSize);

    return (
        <section className="map-popover" data-map-evidence aria-label="Connection evidence">
            <header>
                <GitPullRequest size={16} />
                <h3>Connection</h3>
                <button aria-label="Close connection" onClick={close}>
                    <X size={15} />
                </button>
            </header>
            <div className="map-endpoints">
                <b>{start}</b>
                <ArrowDown size={12} />
                <b>{end}</b>
            </div>
            <div className="map-list-caption">
                {edge.sites.length} source {edge.sites.length === 1 ? 'reference' : 'references'}
            </div>
            <ol className="map-evidence">
                {edge.sites.slice(page * pageSize, (page + 1) * pageSize).map((site, index) => (
                    <li key={page * pageSize + index}>
                        <button onClick={() => source(site.from, site.line)} title="Inspect source line">
                            <span>
                                <FileCode2 size={13} />
                                {site.from}:{site.line}
                                {site.endLine && site.endLine !== site.line ? '–' + site.endLine : ''}
                                <ArrowUpRight size={13} />
                            </span>
                            <code>{site.expression ?? site.specifier}</code>
                            <small>
                                {[site.kind, site.form, site.resolution].filter(Boolean).join(' · ')}
                            </small>
                        </button>
                    </li>
                ))}
            </ol>
            {pageCount > 1 && (
                <footer>
                    <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                        Previous
                    </button>
                    <span>
                        {page + 1} / {pageCount}
                    </span>
                    <button disabled={page + 1 === pageCount} onClick={() => setPage(page + 1)}>
                        Next
                    </button>
                </footer>
            )}
        </section>
    );
}

interface EntityProps {
    node: MapNode;
    analysis: Analysis;
    choose: (path: string) => void;
    close: () => void;
}

export function EntityDetails({ node, analysis, choose, close }: EntityProps): ReactElement {
    const definitions = node.definitions;
    const paths = useMemo(() => {
        if (definitions) {
            return definitions;
        }

        const importers = new Set<string>();

        for (const edge of analysis.edges) {
            if (edge.to === node.label && edge.status === 'external') {
                importers.add(edge.from);
            }
        }

        return [...importers].sort();
    }, [definitions, analysis, node.label]);
    const [query, setQuery] = useState('');
    const filtered = paths.filter((path) => path.toLowerCase().includes(query.toLowerCase()));

    return (
        <section className="map-popover" aria-label="Dependency target">
            <header>
                <h3>{node.label}</h3>
                <button onClick={close} aria-label="Close target details">
                    <X size={15} />
                </button>
            </header>
            <div className="map-list-caption">
                {definitions ? 'Declared members' : 'Importing files'} · {paths.length}
            </div>
            {paths.length > 10 && (
                <input
                    aria-label="Filter related files"
                    placeholder="Find file…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
            )}
            <ul className="map-path-list">
                {filtered.slice(0, 40).map((path) => (
                    <li key={path}>
                        <button onClick={() => choose(path)}>{path}</button>
                    </li>
                ))}
            </ul>
            {filtered.length > 40 && <small>Refine your search to see more files.</small>}
        </section>
    );
}

interface TraceProps {
    selected: string;
    analysis: Analysis;
    route: string[];
    setRoute: (route: string[]) => void;
    choose: (path: string) => void;
    close: () => void;
}

export function TracePanel({
    selected,
    analysis,
    route,
    setRoute,
    choose,
    close,
}: TraceProps): ReactElement {
    const [query, setQuery] = useState('');
    const [target, setTarget] = useState('');
    const targets = useMemo(() => {
        const input = query.trim().toLowerCase();

        return analysis.files
            .filter((file) => file.path !== selected && file.path.toLowerCase().includes(input))
            .slice(0, 35);
    }, [analysis.files, query, selected]);
    const found = target && route.length > 0;

    return (
        <section className="map-popover" data-map-trace aria-label="Trace dependencies">
            <header>
                <Route size={16} />
                <h3>Trace a dependency</h3>
                <button onClick={close} aria-label="Close route">
                    <X size={15} />
                </button>
            </header>
            <div className="map-list-caption">Starting file</div>
            <code className="map-start">{selected}</code>
            <label className="map-input-label">
                Destination
                <input
                    value={query}
                    placeholder="Find a destination file…"
                    onChange={(event) => setQuery(event.target.value)}
                />
            </label>
            <select
                aria-label="Destination file"
                value={target}
                onChange={(event) => {
                    const path = event.target.value;

                    setTarget(path);
                    setRoute(tracePath(analysis, selected, path));
                }}
            >
                <option value="">Choose file</option>
                {targets.map((file) => (
                    <option key={file.path} value={file.path}>
                        {file.path}
                    </option>
                ))}
            </select>
            {found && (
                <ol className="map-path-list">
                    {route.map((path) => (
                        <li key={path}>
                            <button onClick={() => choose(path)}>
                                <CornerDownRight size={12} />
                                {path}
                            </button>
                        </li>
                    ))}
                </ol>
            )}
            {target && !found && <p>No directed internal-file path connects these files.</p>}
        </section>
    );
}
