import type { JSX } from 'react';
interface ResizeProps {
    side: 'left' | 'right';
    width: number;
    resize: (width: number) => void;
}
export function ResizeHandle({ side, width, resize }: ResizeProps): JSX.Element {
    const direction = side === 'left' ? 1 : -1;
    const maximum = side === 'left' ? 460 : 580;

    function move(delta: number): void {
        resize(Math.min(maximum, Math.max(225, width + delta * direction)));
    }

    return (
        <div
            className={'resize ' + side}
            role="separator"
            aria-label={'Resize ' + (side === 'left' ? 'explorer' : 'inspector')}
            aria-orientation="vertical"
            aria-valuenow={width}
            aria-valuemax={maximum}
            aria-valuemin={225}
            tabIndex={0}
            onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    event.preventDefault();
                    move(event.key === 'ArrowRight' ? 12 : -12);
                }
            }}
            onPointerDown={(event) => {
                const handle = event.currentTarget;
                const startX = event.clientX;

                handle.setPointerCapture(event.pointerId);
                const drag = (pointer: PointerEvent): void => move(pointer.clientX - startX);

                function finish(): void {
                    handle.removeEventListener('pointermove', drag);
                    handle.removeEventListener('lostpointercapture', finish);
                }

                handle.addEventListener('pointermove', drag);
                handle.addEventListener('lostpointercapture', finish);
            }}
        />
    );
}
