import {
    ArrowDownLeft,
    ArrowUpRight,
    Braces,
    Code2,
    ExternalLink,
    FileCode2,
    Focus,
    PanelRightClose,
    TriangleAlert,
} from 'lucide-react';
import { type JSX, useMemo, useState } from 'react';

import type { Analysis, Dependency, FileNode } from '../core/types';
import type { LoadedProject } from '../providers';
import { FileMark, fileName, IconButton, langNames, VirtualRows } from './common';
import { SourceViewer } from './SourceViewer';

interface InspectorProps {
    file: FileNode;
    analysis: Analysis;
    project: LoadedProject;
    sourceLine: number | null;
    onSource: (line: number | null) => void;
    onSelect: (path: string, line?: number | null) => void;
    onHide: () => void;
    onFocus: () => void;
}
export function Inspector({
    file,
    analysis,
    project,
    sourceLine,
    onSource,
    onSelect,
    onHide,
    onFocus,
}: InspectorProps): JSX.Element {
    const [expanded, setExpanded] = useState(false);
    const outgoing = useMemo(
        () => analysis.edges.filter((edge) => edge.from === file.path),
        [analysis, file],
    );
    const incoming = useMemo(
        () =>
            analysis.edges.filter(
                (edge) =>
                    edge.status === 'internal' && edge.targetKind === 'file' && edge.to === file.path,
            ),
        [analysis, file],
    );
    const cycle = useMemo(
        () => analysis.cycles.find((group) => group.includes(file.path)),
        [analysis, file],
    );
    const aggregateCycles =
        analysis.groupCycles?.filter((group) => group.files.includes(file.path)) ?? [];
    const href =
        project.meta.url &&
        project.meta.url +
            '/blob/' +
            encodeURIComponent(project.meta.sha) +
            '/' +
            file.path.split('/').map(encodeURIComponent).join('/') +
            (sourceLine ? '#L' + sourceLine : '');

    function record(edge: Dependency, index: number, inbound = false): JSX.Element {
        const label = inbound ? edge.from : edge.to;
        const canNavigate =
            inbound || (edge.status === 'internal' && (!edge.targetKind || edge.targetKind === 'file'));

        return (
            <div key={index} className="edge-record">
                <button
                    disabled={!canNavigate}
                    className="relation"
                    title={label}
                    onClick={() => onSelect(label)}
                >
                    <span>{fileName(label)}</span>
                    <small>{edge.status === 'internal' ? edge.kind : edge.status}</small>
                </button>
                <button
                    title={edge.resolution}
                    className="expression"
                    onClick={() => onSelect(edge.from, edge.line)}
                >
                    <span>L{edge.line}</span>
                    <code>{edge.expression || edge.specifier}</code>
                </button>
                {edge.candidates?.length || edge.members?.length ? (
                    <details>
                        <summary>
                            {edge.targetKind || 'Target'} · {(edge.candidates ?? edge.members)?.length}{' '}
                            files
                        </summary>
                        {(edge.candidates ?? edge.members)?.map((path) => (
                            <button key={path} onClick={() => onSelect(path)}>
                                {path}
                            </button>
                        ))}
                    </details>
                ) : null}
            </div>
        );
    }

    return (
        <>
            <div className="panel-title">
                <span>
                    <FileCode2 />
                    File details
                </span>
                <IconButton title="Hide inspector" onClick={onHide}>
                    <PanelRightClose />
                </IconButton>
            </div>
            <div className="file-head">
                <div className="file-identity">
                    <FileMark lang={file.language} />
                    <h2>{fileName(file.path)}</h2>
                </div>
                <p>{file.path}</p>
            </div>
            <div className="tab-line">
                <button className={sourceLine === null ? 'current' : ''} onClick={() => onSource(null)}>
                    Overview
                </button>
                <button
                    className={sourceLine !== null ? 'current' : ''}
                    onClick={() => onSource(sourceLine ?? 1)}
                >
                    <Code2 />
                    Source
                </button>
            </div>
            {sourceLine !== null ? (
                <SourceViewer source={project.sources[file.path] ?? ''} line={sourceLine} />
            ) : (
                <div className="inspect-scroll">
                    <dl className="file-facts">
                        <div>
                            <dt>Language</dt>
                            <dd>{langNames[file.language] ?? file.language}</dd>
                        </div>
                        <div>
                            <dt>Source lines</dt>
                            <dd>{file.lines}</dd>
                        </div>
                    </dl>
                    {file.diagnostics?.map((message, index) => (
                        <p className="notice" key={index}>
                            <TriangleAlert />
                            {message}
                        </p>
                    ))}
                    {aggregateCycles.map((group) => (
                        <section className="detail-section" key={group.names.join('|')}>
                            <h3>{group.kind} cycle</h3>
                            <p>{group.names.join(', ')}</p>
                        </section>
                    ))}
                    {cycle && (
                        <section className="detail-section">
                            <h3>Cycle members</h3>
                            {cycle.map((path) => (
                                <button className="relation" key={path} onClick={() => onSelect(path)}>
                                    {path}
                                </button>
                            ))}
                        </section>
                    )}
                    <section className="detail-section">
                        <h3>
                            <ArrowUpRight />
                            Outgoing <b>{outgoing.length}</b>
                        </h3>
                        {outgoing.length === 0 && <p>No outgoing records.</p>}
                        <div className={'records' + (expanded ? ' expanded' : '')}>
                            {outgoing
                                .slice(0, expanded ? undefined : 7)
                                .map((edge, index) => record(edge, index))}
                        </div>
                        {outgoing.length > 7 && (
                            <button className="text-button" onClick={() => setExpanded(!expanded)}>
                                {expanded ? 'Show fewer' : 'Show all ' + outgoing.length}
                            </button>
                        )}
                    </section>
                    <section className="detail-section">
                        <h3>
                            <ArrowDownLeft />
                            Incoming <b>{incoming.length}</b>
                        </h3>
                        {incoming.length === 0 ? (
                            <p>No direct incoming file records.</p>
                        ) : (
                            <VirtualRows
                                items={incoming}
                                height={57}
                                label="Incoming dependencies"
                                style={{ height: Math.min(incoming.length, 4) * 57 }}
                                render={(edge, index) => record(edge, index, true)}
                            />
                        )}
                    </section>
                    <section className="detail-section">
                        <h3>
                            <Braces />
                            Declarations &amp; exports <b>{file.exports.length}</b>
                        </h3>
                        <div className="exports">
                            {file.exports.length ? (
                                file.exports.map((name) => <code key={name}>{name}</code>)
                            ) : (
                                <p>None recorded.</p>
                            )}
                        </div>
                    </section>
                </div>
            )}
            <div className="inspector-actions">
                <button className="basic" onClick={onFocus}>
                    <Focus />
                    Focus view
                </button>
                {href && (
                    <a href={href} target="_blank" rel="noreferrer" className="basic">
                        <ExternalLink />
                        GitHub
                    </a>
                )}
            </div>
        </>
    );
}
