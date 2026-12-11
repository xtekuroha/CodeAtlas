import {
    BarChart3,
    ChevronDown,
    Focus,
    GitFork,
    Layers3,
    ListFilter,
    Maximize,
    Minus,
    PanelLeftOpen,
    Plus,
    Repeat2,
    Search as SearchIcon,
    Waypoints,
    X,
} from 'lucide-react';
import { type CSSProperties, type JSX, useEffect, useMemo, useState } from 'react';

import type { Lang } from '../core/types';
import { GraphView } from '../visualization/GraphView';
import type { ColorMode, MapMode, Theme } from '../visualization/types';
import { Analytics, type Scope } from './Analytics';
import { countLabel, IconButton, langNames, saveSetting, setting } from './common';
import { Explorer } from './Explorer';
import { Inspector } from './Inspector';
import { ResizeHandle } from './ResizeHandle';
import Search from './Search';
import type { Snapshot } from './useProject';

const views = [
    { id: 'architecture', title: 'Architecture', icon: Layers3 },
    { id: 'dependencies', title: 'Dependencies', icon: Waypoints },
    { id: 'focus', title: 'Focus', icon: Focus },
    { id: 'cycles', title: 'Cycles', icon: Repeat2 },
] as const;

interface MapWorkspaceProps {
    snapshot: Snapshot;
    theme: Theme;
}
export function MapWorkspace({ snapshot, theme }: MapWorkspaceProps): JSX.Element {
    const { analysis, project } = snapshot;
    const [mode, setMode] = useState<MapMode>('architecture');
    const [selected, setSelected] = useState<string | null>(null);
    const [sourceLine, setSourceLine] = useState<number | null>(null);
    const [inspect, setInspect] = useState(false);
    const [search, setSearch] = useState(false);
    const [insights, setInsights] = useState(false);
    const [filters, setFilters] = useState(false);
    const [external, setExternal] = useState(false);
    const [color, setColor] = useState<ColorMode>('directory');
    const [scope, setScope] = useState<Scope | null>(null);
    const available = useMemo(
        () => Array.from(new Set(analysis.files.map((file) => file.language))).sort(),
        [analysis],
    );
    const [types, setTypes] = useState<Set<Lang>>(() => new Set(available));
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
    const [explorer, setExplorer] = useState(() => window.innerWidth > 900 && setting('explorer', true));
    const [leftWidth, setLeftWidth] = useState(() => setting('v2-explorer-width', 275));
    const [rightWidth, setRightWidth] = useState(() => setting('v2-inspector-width', 320));
    const [focusToken, setFocusToken] = useState(0);
    const [resetToken, setResetToken] = useState(0);
    const [zoom, setZoom] = useState<{ tick: number; direction: 1 | -1 }>({ tick: 0, direction: 1 });
    const [layoutMs, setLayoutMs] = useState(0);
    const file = useMemo(
        () => analysis.files.find((candidate) => candidate.path === selected),
        [analysis, selected],
    );
    const visiblePaths = useMemo(() => {
        const matchingFiles = new Set<string>();

        for (const candidate of analysis.files) {
            if (types.has(candidate.language) && (!scope || scope.paths.has(candidate.path))) {
                matchingFiles.add(candidate.path);
            }
        }

        return matchingFiles;
    }, [analysis, types, scope]);

    useEffect(() => {
        saveSetting('v2-explorer-width', leftWidth);
        saveSetting('v2-inspector-width', rightWidth);
    }, [leftWidth, rightWidth]);
    useEffect(() => {
        function shortcut(event: KeyboardEvent): void {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setSearch(true);
            }

            if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
                setFilters(false);
                setInspect(false);
            }
        }

        window.addEventListener('keydown', shortcut);

        return () => window.removeEventListener('keydown', shortcut);
    }, []);
    function showFile(filePath: string, line: number | null = null, shouldFocus = true): void {
        if (!visiblePaths.has(filePath)) {
            setTypes(new Set(available));
            setScope(null);
        }

        setSelected(filePath);
        setInspect(true);
        setSourceLine(line);
        setInsights(false);
        if (shouldFocus) {
            setCollapsed((previous) => {
                const next = new Set(previous);

                for (const directory of previous) {
                    if (filePath.startsWith(directory + '/')) {
                        next.delete(directory);
                    }
                }

                return next.size === previous.size ? previous : next;
            });
            setFocusToken((previous) => previous + 1);
        }

        if (window.innerWidth <= 900) {
            setExplorer(false);
        }
    }

    function changeMode(next: MapMode): void {
        setMode(next);
        setInsights(false);
        setScope(null);
        setResetToken((previous) => previous + 1);
        if (next === 'focus' && !selected) {
            setSearch(true);
        }
    }

    function toggleGroup(directory: string): void {
        setCollapsed((previous) => {
            const next = new Set(previous);

            if (next.has(directory)) {
                next.delete(directory);
            } else {
                next.add(directory);
            }

            return next;
        });
    }

    function applyScope(next: Scope): void {
        setScope(next);
        setTypes(new Set(available));
        setExternal(Boolean(next.external));
        setInspect(false);
        setSelected(null);
        setMode(next.mode === 'cycles' ? 'cycles' : 'dependencies');
        if (next.mode) {
            setColor(next.mode);
        }

        setInsights(false);
        setResetToken((previous) => previous + 1);
    }

    function toggleExplorer(): void {
        const next = !explorer;

        setExplorer(next);
        if (window.innerWidth > 900) {
            saveSetting('explorer', next);
        } else if (next) {
            setInspect(false);
        }
    }

    return (
        <>
            <main
                className="workspace"
                style={
                    {
                        '--left-width': leftWidth + 'px',
                        '--right-width': rightWidth + 'px',
                    } as CSSProperties
                }
            >
                {explorer && (
                    <aside className="explorer panel">
                        <Explorer
                            analysis={analysis}
                            name={project.meta.name}
                            selected={selected}
                            onSelect={showFile}
                            onHide={toggleExplorer}
                            grouped={collapsed}
                            onGroup={toggleGroup}
                        />
                        <ResizeHandle side="left" width={leftWidth} resize={setLeftWidth} />
                    </aside>
                )}
                <section className="map-work">
                    <div className="work-heading">
                        <div>
                            {!explorer && (
                                <IconButton title="Show explorer" onClick={toggleExplorer}>
                                    <PanelLeftOpen />
                                </IconButton>
                            )}
                            <h1>{insights ? 'Project insights' : 'Project map'}</h1>
                        </div>
                        <div>
                            <button className="basic find-file" onClick={() => setSearch(true)}>
                                <SearchIcon />
                                <span>Find file</span>
                                <kbd>Ctrl K</kbd>
                            </button>
                            <button
                                className={'basic' + (insights ? ' active' : '')}
                                onClick={() => setInsights(!insights)}
                            >
                                <BarChart3 />
                                {insights ? 'Back to map' : 'Insights'}
                            </button>
                        </div>
                    </div>
                    {insights ? (
                        <Analytics analysis={analysis} apply={applyScope} onSelect={showFile} />
                    ) : (
                        <>
                            <div className="map-controls">
                                <div className="view-switch" aria-label="Map view">
                                    {views.map((view) => (
                                        <button
                                            key={view.id}
                                            aria-pressed={mode === view.id}
                                            className={mode === view.id ? 'selected' : ''}
                                            onClick={() => changeMode(view.id)}
                                        >
                                            <view.icon />
                                            {view.title}
                                        </button>
                                    ))}
                                </div>
                                <button
                                    className={'filter-button' + (filters ? ' active' : '')}
                                    onClick={() => setFilters(!filters)}
                                    aria-expanded={filters}
                                >
                                    <ListFilter />
                                    <span>Filters</span>
                                    <ChevronDown size={12} />
                                </button>
                            </div>
                            {filters && (
                                <div className="filter-drawer">
                                    <label>
                                        Color by{' '}
                                        <select
                                            value={color}
                                            onChange={(event) =>
                                                setColor(event.target.value as ColorMode)
                                            }
                                        >
                                            <option value="directory">Directory</option>
                                            <option value="language">Language</option>
                                            <option value="degree">Connections</option>
                                            <option value="cycles">Cycle membership</option>
                                        </select>
                                    </label>
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={external}
                                            onChange={(event) => setExternal(event.target.checked)}
                                        />
                                        External dependencies
                                    </label>
                                    <div className="language-filters">
                                        {available.map((language) => (
                                            <label key={language}>
                                                <input
                                                    type="checkbox"
                                                    checked={types.has(language)}
                                                    onChange={() =>
                                                        setTypes((previous) => {
                                                            const next = new Set(previous);

                                                            if (next.has(language)) {
                                                                next.delete(language);
                                                            } else {
                                                                next.add(language);
                                                            }

                                                            return next;
                                                        })
                                                    }
                                                />
                                                {langNames[language] ?? language}
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {scope && (
                                <div className="scope-row">
                                    {scope.name} · {countLabel(visiblePaths.size, 'file')}
                                    <button onClick={() => setScope(null)}>
                                        <X />
                                        Clear
                                    </button>
                                </div>
                            )}
                            <div className="canvas">
                                {visiblePaths.size > 0 ? (
                                    <GraphView
                                        analysis={analysis}
                                        selected={
                                            selected && visiblePaths.has(selected) ? selected : null
                                        }
                                        onSelect={(path) => showFile(path, null, false)}
                                        onSource={(path, line) => showFile(path, line, false)}
                                        visiblePaths={visiblePaths}
                                        showExternal={external}
                                        colorMode={color}
                                        collapsed={collapsed}
                                        onExpand={toggleGroup}
                                        theme={theme}
                                        focusToken={focusToken}
                                        resetToken={resetToken}
                                        zoom={zoom}
                                        isolated={mode === 'focus'}
                                        mode={mode}
                                        onLayout={setLayoutMs}
                                    />
                                ) : (
                                    <div className="empty">
                                        <h3>No matching files</h3>
                                        <button
                                            className="basic"
                                            onClick={() => {
                                                setScope(null);
                                                setTypes(new Set(available));
                                            }}
                                        >
                                            Reset filters
                                        </button>
                                    </div>
                                )}
                                {visiblePaths.size > 0 && (
                                    <div className="camera-controls">
                                        <IconButton
                                            title="Zoom out"
                                            onClick={() =>
                                                setZoom((previous) => ({
                                                    tick: previous.tick + 1,
                                                    direction: -1,
                                                }))
                                            }
                                        >
                                            <Minus />
                                        </IconButton>
                                        <IconButton
                                            title="Zoom in"
                                            onClick={() =>
                                                setZoom((previous) => ({
                                                    tick: previous.tick + 1,
                                                    direction: 1,
                                                }))
                                            }
                                        >
                                            <Plus />
                                        </IconButton>
                                        <IconButton
                                            title="Fit map"
                                            onClick={() => setResetToken((previous) => previous + 1)}
                                        >
                                            <Maximize />
                                        </IconButton>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </section>
                {inspect && file && (
                    <aside className="inspector panel">
                        <ResizeHandle side="right" width={rightWidth} resize={setRightWidth} />
                        <Inspector
                            key={file.path}
                            file={file}
                            project={project}
                            analysis={analysis}
                            sourceLine={sourceLine}
                            onSource={(line) => setSourceLine(line)}
                            onSelect={showFile}
                            onHide={() => setInspect(false)}
                            onFocus={() => {
                                setMode('focus');
                                setFocusToken((previous) => previous + 1);
                            }}
                        />
                    </aside>
                )}
            </main>
            <footer
                className="status"
                data-load-ms={snapshot.loadMs}
                data-parse-ms={analysis.timings?.parseMs}
                data-resolve-ms={analysis.timings?.resolveMs}
                data-graph-ms={analysis.timings?.graphMs}
                data-layout-ms={layoutMs}
            >
                <span>
                    <GitFork />
                    {countLabel(analysis.files.length, 'file')}
                </span>
                <span>{countLabel(analysis.edges.length, 'dependency record')}</span>
                <button onClick={() => changeMode('cycles')}>
                    {countLabel(
                        analysis.cycles.length + (analysis.groupCycles?.length ?? 0),
                        'cyclic group',
                    )}
                </button>
                <div className="push" />
                {Boolean(project.meta.skipped) && <span>{project.meta.skipped} skipped</span>}
                <span>{snapshot.cached ? 'Cached snapshot' : project.meta.branch}</span>
            </footer>
            {search && (
                <Search
                    analysis={analysis}
                    onSelect={(path) => showFile(path)}
                    onClose={() => setSearch(false)}
                />
            )}
        </>
    );
}
