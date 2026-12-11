import type { ELK } from 'elkjs/lib/elk-api';
import { useEffect, useRef, useState } from 'react';

import { arrange, createEngine } from './elk';
import { layoutInput } from './layout';
import type { ArchitectureMap, Direction, PlacedMap } from './types';

interface LayoutState {
    map: ArchitectureMap;
    direction: Direction;
    layout?: PlacedMap;
    error?: string;
}

export function useMapLayout(
    map: ArchitectureMap,
    direction: Direction,
    onLayout?: (milliseconds: number) => void,
): LayoutState | undefined {
    const [state, setState] = useState<LayoutState>();
    const engine = useRef<ELK | undefined>(undefined);
    const failure = useRef<(() => void) | undefined>(undefined);
    const report = useRef(onLayout);

    useEffect(() => {
        report.current = onLayout;
    }, [onLayout]);

    useEffect(() => {
        if (map.nodes.length === 0) {
            return;
        }

        let active = true;
        let pending = true;

        failure.current = () => {
            if (active) {
                setState({
                    map,
                    direction,
                    error: 'The layout worker could not load. Reopen this view to retry.',
                });
            }
        };

        async function run(): Promise<void> {
            try {
                const session = engine.current ?? (await createEngine(() => failure.current?.()));

                if (!active) {
                    session.terminateWorker();

                    return;
                }

                engine.current = session;
                const layout = await arrange(session, layoutInput(map), direction);

                pending = false;
                if (active) {
                    setState({ map, direction, layout });
                    report.current?.(layout.milliseconds);
                }
            } catch (error) {
                pending = false;
                if (active) {
                    setState({
                        map,
                        direction,
                        error: error instanceof Error ? error.message : 'Map layout failed.',
                    });
                }
            }
        }

        void run();

        return () => {
            active = false;
            if (pending) {
                engine.current?.terminateWorker();
                engine.current = undefined;
            }
        };
    }, [map, direction]);

    useEffect(() => {
        return () => {
            engine.current?.terminateWorker();
            engine.current = undefined;
        };
    }, []);
    if (state?.map === map && state.direction === direction) {
        return state;
    }

    return undefined;
}
