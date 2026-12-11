import {
    Archive,
    ArrowRight,
    ArrowUpRight,
    BookOpen,
    ChevronRight,
    Clock3,
    FolderOpen,
    GitBranch,
    History,
    LoaderCircle,
    LockKeyhole,
    TriangleAlert,
} from 'lucide-react';
import { type JSX, useEffect, useRef, useState } from 'react';

import { listRecent, type RecentProject } from '../storage/cache';
import type { Theme } from '../visualization/types';
import OpenProject from './OpenProject';
import { type ProjectSession, type Request, stageLabels } from './useProject';

interface HomeProps {
    theme: Theme;
    session: ProjectSession;
    onOpen: (request: Request) => void;
    initialUrl?: string;
    initialBranch?: string;
}
export function Home({ theme, session, onOpen, initialUrl, initialBranch }: HomeProps): JSX.Element {
    const [recent, setRecent] = useState<RecentProject[]>([]);
    const [remember, setRemember] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [localError, setLocalError] = useState('');
    const archive = useRef<HTMLInputElement>(null);
    const folder = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let mounted = true;

        void listRecent().then((entries) => {
            if (mounted) {
                setRecent(entries);
            }
        });

        return () => {
            mounted = false;
        };
    }, []);
    function openZip(file?: File): void {
        if (!file) {
            return;
        }

        if (!file.name.toLowerCase().endsWith('.zip')) {
            setLocalError('Choose a project ZIP or use Open folder.');

            return;
        }

        setLocalError('');
        onOpen({ kind: 'zip', file, remember });
    }

    return (
        <main className="home-scroll">
            <div className="home">
                <div className="home-heading">
                    <h1>Project library</h1>
                    <p>Open source files to explore their structure and dependencies.</p>
                </div>
                <div className="home-grid">
                    <section className="import-block">
                        <h2>Open a project</h2>
                        <OpenProject
                            onOpen={(url, branch) => onOpen({ kind: 'github', url, branch })}
                            disabled={Boolean(session.progress)}
                            initialUrl={initialUrl}
                            initialBranch={initialBranch}
                        />
                        <div
                            className={'local-import' + (dragging ? ' drag-active' : '')}
                            onDragOver={(event) => {
                                event.preventDefault();
                                setDragging(true);
                            }}
                            onDragLeave={() => setDragging(false)}
                            onDrop={(event) => {
                                event.preventDefault();
                                setDragging(false);
                                openZip(event.dataTransfer.files[0]);
                            }}
                        >
                            <h3>From this device</h3>
                            <div className="local-buttons">
                                <button className="basic" onClick={() => folder.current?.click()}>
                                    <FolderOpen />
                                    Open folder
                                </button>
                                <button className="basic" onClick={() => archive.current?.click()}>
                                    <Archive />
                                    Open ZIP
                                </button>
                            </div>
                            <input
                                ref={archive}
                                type="file"
                                accept=".zip,application/zip"
                                aria-label="Project ZIP"
                                hidden
                                onChange={(event) => {
                                    openZip(event.target.files?.[0]);
                                    event.target.value = '';
                                }}
                            />
                            <input
                                ref={folder}
                                type="file"
                                multiple
                                {...{ webkitdirectory: '' }}
                                aria-label="Project folder"
                                hidden
                                onChange={(event) => {
                                    const files = Array.from(event.target.files ?? []);

                                    if (files.length) {
                                        onOpen({ kind: 'folder', files, remember });
                                    }

                                    event.target.value = '';
                                }}
                            />
                            <label className="remember">
                                <input
                                    type="checkbox"
                                    checked={remember}
                                    onChange={(event) => setRemember(event.target.checked)}
                                />
                                Keep a copy in Recent projects
                            </label>
                        </div>
                        <p className="privacy">
                            <LockKeyhole size={14} />
                            Local files stay in this browser.
                        </p>
                    </section>
                    <section className="demo-block">
                        <div className="demo-summary">
                            <div className="demo-caption">
                                <BookOpen size={16} /> Bundled project
                            </div>
                            <h2>Inside CodeAtlas</h2>
                            <p>Explore the source tree that powers this workspace.</p>
                        </div>
                        <button
                            className="preview-link"
                            onClick={() => onOpen({ kind: 'demo' })}
                            aria-label="Explore the CodeAtlas example"
                        >
                            <img
                                src={
                                    import.meta.env.BASE_URL +
                                    (theme === 'dark' ? 'example-map-dark.webp' : 'example-map.webp')
                                }
                                alt="Architecture map of CodeAtlas source directories"
                            />
                        </button>
                        <div className="demo-actions">
                            <button onClick={() => onOpen({ kind: 'demo' })}>
                                Explore CodeAtlas <ArrowRight size={17} />
                            </button>
                            <button
                                className="small-example"
                                onClick={() => onOpen({ kind: 'demo', sample: 'relay' })}
                            >
                                Small example <ArrowUpRight size={14} />
                            </button>
                        </div>
                    </section>
                </div>
                {(session.error || localError) && (
                    <div className="home-error" role="alert">
                        <TriangleAlert />
                        {session.error || localError}
                    </div>
                )}
                {session.progress && (
                    <section className="load-progress" role="status">
                        <LoaderCircle className="spin" />
                        <strong>{stageLabels[session.progress.stage]}</strong>
                        {session.progress.total > 0 && (
                            <span>
                                {session.progress.done} / {session.progress.total}
                            </span>
                        )}
                        <button className="basic" onClick={session.cancel}>
                            Cancel
                        </button>
                    </section>
                )}
                <section className="recent-projects">
                    <h2>
                        <History size={20} /> Recent projects
                    </h2>
                    {recent.length === 0 ? (
                        <div className="empty-recent">
                            <Clock3 size={19} />
                            <span>Saved projects will appear here for offline reopening.</span>
                        </div>
                    ) : (
                        <ul>
                            {recent.map((entry) => (
                                <li key={entry.key}>
                                    <button onClick={() => onOpen({ kind: 'recent', entry })}>
                                        <FolderOpen size={18} />
                                        <strong>{entry.meta.name}</strong>
                                        <span>
                                            <GitBranch size={13} />
                                            {entry.meta.branch}
                                        </span>
                                        <small>{entry.fileCount} files</small>
                                        <ChevronRight size={16} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
        </main>
    );
}
