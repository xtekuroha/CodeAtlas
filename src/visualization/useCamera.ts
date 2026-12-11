import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';

import type { Box, PlacedMap, Point } from './types';
import type { Camera, Size } from './viewport';
import { fitCamera, focusCamera, zoomCamera } from './viewport';

export function useSize(ref: RefObject<HTMLDivElement | null>): Size {
    const [size, setSize] = useState<Size>({ width: 900, height: 600 });

    useEffect(() => {
        const element = ref.current;

        if (!element) {
            return;
        }

        const read = () => {
            if (element.clientWidth && element.clientHeight) {
                setSize({ width: element.clientWidth, height: element.clientHeight });
            }
        };

        read();
        const observer = new ResizeObserver(read);

        observer.observe(element);

        return () => observer.disconnect();
    }, [ref]);

    return size;
}

interface CameraProps {
    size: Size;
    layout: PlacedMap;
    selected?: Box;
    focusToken: number;
    resetToken: number;
    zoom: { tick: number; direction: 1 | -1 };
}

export function useCamera(props: CameraProps) {
    const { size, layout, selected, focusToken, resetToken, zoom } = props;
    const svg = useRef<SVGSVGElement>(null);
    const [manual, setManual] = useState<{ layout: PlacedMap; camera: Camera; size: Size }>();
    const home = fitCamera(size, layout);
    const camera = manual?.layout === layout && manual.size === size ? manual.camera : home;
    const live = useRef({ size, layout, camera });
    const previous = useRef({ focusToken, resetToken, zoom: zoom.tick });
    const gesture = useRef<{ start: Point; camera: Camera; distance: number } | undefined>(undefined);
    const pointers = useRef(new Map<number, Point>());
    const moved = useRef(false);

    useEffect(() => {
        live.current = { size, layout, camera };
    }, [size, layout, camera]);

    function setCamera(next: Camera): void {
        const current = live.current;

        current.camera = next;
        setManual({ camera: next, layout: current.layout, size: current.size });
    }

    useEffect(() => {
        if (previous.current.resetToken !== resetToken) {
            previous.current.resetToken = resetToken;
            setManual(undefined);
        }

        if (previous.current.focusToken !== focusToken && selected) {
            previous.current.focusToken = focusToken;
            setCamera(focusCamera(size, selected, live.current.camera));
        }

        if (previous.current.zoom !== zoom.tick) {
            previous.current.zoom = zoom.tick;
            setCamera(
                zoomCamera(live.current.camera, zoom.direction === 1 ? 1.32 : 1 / 1.32, {
                    x: size.width / 2,
                    y: size.height / 2,
                }),
            );
        }
    }, [resetToken, focusToken, selected, zoom.tick, zoom.direction, size]);

    useEffect(() => {
        const element = svg.current;

        if (!element) {
            return;
        }

        const handleWheel = (event: WheelEvent) => {
            event.preventDefault();
            const bounds = element.getBoundingClientRect();
            const amount = Math.exp(Math.max(-1, Math.min(1, -event.deltaY * 0.0025)));

            setCamera(
                zoomCamera(live.current.camera, amount, {
                    x: event.clientX - bounds.left,
                    y: event.clientY - bounds.top,
                }),
            );
        };

        element.addEventListener('wheel', handleWheel, { passive: false });

        return () => element.removeEventListener('wheel', handleWheel);
    }, []);

    function pointerPosition(event: ReactPointerEvent<SVGSVGElement>): Point {
        const bounds = event.currentTarget.getBoundingClientRect();

        return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    }

    function startGesture(): void {
        const [first, second] = pointers.current.values();

        if (!first) {
            gesture.current = undefined;

            return;
        }

        const distance = second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
        const start = second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first;

        gesture.current = { start, distance, camera: live.current.camera };
    }

    function pointerDown(event: ReactPointerEvent<SVGSVGElement>): void {
        if (event.button !== 0) {
            return;
        }

        if (pointers.current.size === 0) {
            moved.current = false;
        }

        pointers.current.set(event.pointerId, pointerPosition(event));
        (event.target as Element).setPointerCapture(event.pointerId);
        startGesture();
    }

    function pointerMove(event: ReactPointerEvent<SVGSVGElement>): void {
        const active = gesture.current;

        if (!active || !pointers.current.has(event.pointerId)) {
            return;
        }

        pointers.current.set(event.pointerId, pointerPosition(event));
        const [first, second] = pointers.current.values();
        const center = second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first;
        const dx = center.x - active.start.x;
        const dy = center.y - active.start.y;

        if (Math.hypot(dx, dy) < 3 && !second && !moved.current) {
            return;
        }

        moved.current = true;
        let next = active.camera;

        if (second && active.distance > 0) {
            const distance = Math.hypot(first.x - second.x, first.y - second.y);

            next = zoomCamera(next, distance / active.distance, active.start);
        }

        setCamera({ ...next, x: next.x + dx, y: next.y + dy });
    }

    function pointerUp(event: ReactPointerEvent<SVGSVGElement>): void {
        pointers.current.delete(event.pointerId);
        startGesture();
    }

    return { svg, camera, moved, pointerDown, pointerMove, pointerUp };
}
