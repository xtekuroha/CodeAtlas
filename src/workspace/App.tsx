import { ArrowLeft, BookOpen, ChevronRight, FolderOpen, GitBranch, Moon, Sun } from 'lucide-react';
import { type JSX, useEffect, useState } from 'react';

import type { Theme } from '../visualization/types';
import { IconButton, saveSetting, setting } from './common';
import { Home } from './Home';
import { LanguageSupport } from './LanguageSupport';
import { MapWorkspace } from './MapWorkspace';
import { type Request, useProject } from './useProject';
export default function App(): JSX.Element {
    const session = useProject();
    const [page, setPage] = useState<'home' | 'map'>('home');
    const [theme, setTheme] = useState<Theme>(() =>
        setting<Theme>('theme', 'light') === 'dark' ? 'dark' : 'light',
    );
    const [support, setSupport] = useState(false);
    const [selectBranch, setSelectBranch] = useState(false);
    const snapshot = session.snapshot;
    const showMap = page === 'map' && snapshot !== null;

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        saveSetting('theme', theme);
    }, [theme]);

    async function open(request: Request): Promise<void> {
        if (await session.open(request)) {
            setPage('map');
            setSelectBranch(false);
        }
    }

    function library(branch = false): void {
        session.clearError();
        setSelectBranch(branch);
        setPage('home');
    }

    const themeAction = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

    return (
        <div className="app" data-theme={theme}>
            <header className="topbar">
                <button className="brand" onClick={() => library()} title="Project library">
                    <img src={import.meta.env.BASE_URL + 'atlas.svg'} alt="" width="34" height="34" />
                    CodeAtlas
                </button>
                <span className="header-divider" />
                <button className="library-link" onClick={() => library()}>
                    Projects
                </button>
                {showMap && (
                    <div className="project-id">
                        <ChevronRight />
                        <strong>{snapshot.project.meta.name}</strong>
                        {snapshot.kind === 'github' && (
                            <button title="Change branch" onClick={() => library(true)}>
                                <GitBranch size={14} />
                                {snapshot.project.meta.branch}
                            </button>
                        )}
                    </div>
                )}
                <div className="push" />
                {!showMap && snapshot && (
                    <button
                        className="return-link"
                        onClick={() => {
                            session.cancel();
                            setPage('map');
                        }}
                    >
                        <ArrowLeft />
                        Return to map
                    </button>
                )}
                <button
                    className="support-button"
                    onClick={() => setSupport(true)}
                    title="Language support"
                >
                    <BookOpen />
                    <span>Language support</span>
                </button>
                <IconButton
                    title={themeAction}
                    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                >
                    {theme === 'dark' ? <Sun /> : <Moon />}
                </IconButton>
                {showMap && (
                    <button className="basic top-open" onClick={() => library()}>
                        <FolderOpen />
                        Open project
                    </button>
                )}
            </header>
            {showMap ? (
                <MapWorkspace
                    key={[
                        snapshot.kind,
                        snapshot.project.meta.sha,
                        snapshot.project.meta.name,
                        snapshot.project.meta.branch,
                    ].join('|')}
                    snapshot={snapshot}
                    theme={theme}
                />
            ) : (
                <Home
                    key={selectBranch ? 'branch' : 'library'}
                    theme={theme}
                    session={session}
                    onOpen={(request) => void open(request)}
                    initialUrl={selectBranch ? snapshot?.project.meta.url : undefined}
                    initialBranch={selectBranch ? snapshot?.project.meta.branch : undefined}
                />
            )}
            {support && <LanguageSupport onClose={() => setSupport(false)} />}
        </div>
    );
}
