import { ArrowUpRight, Repeat2 } from 'lucide-react';
import { type JSX, useMemo, useState } from 'react';

import type { Analysis, Dependency, FileNode } from '../core/types';
import { countLabel, FileMark, langNames, VirtualRows } from './common';

export interface Scope {
    name: string;
    paths: Set<string>;
    external?: boolean;
    mode?: 'cycles' | 'degree' | 'language';
}
interface AnalyticsProps {
    analysis: Analysis;
    apply: (scope: Scope) => void;
    onSelect: (path: string, line?: number | null) => void;
}
type Rank = 'incoming' | 'outgoing' | 'lines';
export function Analytics({ analysis, apply, onSelect }: AnalyticsProps): JSX.Element {
    const [order, setOrder] = useState<Rank>('incoming');
    const [issue, setIssue] = useState<Dependency['status']>('unresolved');
    const groups = useMemo(() => {
        const result = new Map<string, FileNode[]>();

        for (const file of analysis.files) {
            const files = result.get(file.language) ?? [];

            files.push(file);
            result.set(file.language, files);
        }

        return [...result].sort((first, second) => second[1].length - first[1].length);
    }, [analysis]);
    const ranking = useMemo(() => {
        const rows = analysis.files.map((file) => ({
            file,
            value: order === 'lines' ? file.lines : analysis[order][file.path].length,
        }));

        return rows.sort(
            (first, second) =>
                second.value - first.value || first.file.path.localeCompare(second.file.path),
        );
    }, [analysis, order]);
    const issues = useMemo(
        () => analysis.edges.filter((edge) => edge.status === issue),
        [analysis, issue],
    );
    const cycles = useMemo(
        () => [
            ...analysis.cycles.map((files) => ({ label: 'Files', members: files, files })),
            ...(analysis.groupCycles ?? []).map((group) => ({
                label: group.kind,
                members: group.names,
                files: group.files,
            })),
        ],
        [analysis],
    );
    const external = analysis.edges.filter((edge) => edge.status === 'external');
    const entryFiles = analysis.files.filter((file) => analysis.incoming[file.path].length === 0);

    return (
        <div className="analytics">
            <div className="metrics">
                <button
                    onClick={() =>
                        apply({
                            name: 'Files without incoming links',
                            paths: new Set(entryFiles.map((file) => file.path)),
                        })
                    }
                >
                    Files without incoming links<b>{entryFiles.length}</b>
                    <ArrowUpRight />
                </button>
                <button
                    onClick={() =>
                        apply({
                            name: 'External dependencies',
                            paths: new Set(external.map((edge) => edge.from)),
                            external: true,
                        })
                    }
                >
                    External dependency targets<b>{new Set(external.map((edge) => edge.to)).size}</b>
                    <ArrowUpRight />
                </button>
            </div>
            <section>
                <div className="ranking-head">
                    <h3>File ranking</h3>
                    <select
                        value={order}
                        aria-label="Rank files by"
                        onChange={(event) => setOrder(event.target.value as Rank)}
                    >
                        <option value="incoming">Incoming links</option>
                        <option value="outgoing">Outgoing links</option>
                        <option value="lines">Source lines</option>
                    </select>
                </div>
                <VirtualRows
                    label="Ranked files"
                    items={ranking}
                    height={32}
                    style={{ height: Math.min(6, ranking.length) * 32 }}
                    render={({ file, value }) => (
                        <button className="rank-row" key={file.path} onClick={() => onSelect(file.path)}>
                            <FileMark lang={file.language} />
                            <span>{file.path}</span>
                            <b>{value}</b>
                        </button>
                    )}
                />
            </section>
            <section>
                <h3>Languages and file types</h3>
                <div className="language-bars">
                    {groups.map(([language, files]) => (
                        <button
                            key={language}
                            onClick={() =>
                                apply({
                                    name: langNames[language],
                                    mode: 'language',
                                    paths: new Set(files.map((file) => file.path)),
                                })
                            }
                        >
                            <FileMark lang={language} />
                            {langNames[language] ?? language}
                            <meter value={files.length} min={0} max={analysis.files.length} />
                            <b>{files.length}</b>
                        </button>
                    ))}
                </div>
            </section>
            <section>
                <div className="ranking-head">
                    <h3>Dependency diagnostics</h3>
                    <select
                        aria-label="Diagnostic type"
                        value={issue}
                        onChange={(event) => setIssue(event.target.value as Dependency['status'])}
                    >
                        <option value="unresolved">Unresolved</option>
                        <option value="ambiguous">Ambiguous</option>
                        <option value="dynamic">Dynamic</option>
                    </select>
                </div>
                {issues.length > 0 ? (
                    <>
                        <button
                            className="text-button"
                            onClick={() =>
                                apply({
                                    name: issue + ' dependencies',
                                    paths: new Set(issues.map((edge) => edge.from)),
                                })
                            }
                        >
                            Show {countLabel(issues.length, 'record')} on map
                        </button>
                        <VirtualRows
                            items={issues}
                            label="Dependency diagnostics"
                            height={32}
                            style={{ height: 32 * Math.min(6, issues.length) }}
                            render={(edge, index) => (
                                <button
                                    className="rank-row"
                                    key={index}
                                    onClick={() => onSelect(edge.from, edge.line)}
                                >
                                    <span>
                                        {edge.from}:{edge.line} · {edge.specifier}
                                    </span>
                                </button>
                            )}
                        />
                    </>
                ) : (
                    <p>No {issue} dependency records.</p>
                )}
            </section>
            <section>
                <h3>Cyclic groups</h3>
                {cycles.length === 0 ? (
                    <p>No cyclic groups found.</p>
                ) : (
                    <VirtualRows
                        items={cycles}
                        label="Cyclic groups"
                        height={32}
                        style={{ height: 32 * Math.min(6, cycles.length) }}
                        render={(cycle, index) => (
                            <button
                                className="rank-row"
                                key={index}
                                onClick={() =>
                                    apply({
                                        name: 'Cycle ' + (index + 1),
                                        paths: new Set(cycle.files),
                                        mode: 'cycles',
                                    })
                                }
                            >
                                <Repeat2 />
                                <span>
                                    {cycle.label} · {cycle.members.join(', ')}
                                </span>
                                <b>{cycle.members.length}</b>
                            </button>
                        )}
                    />
                )}
            </section>
        </div>
    );
}
