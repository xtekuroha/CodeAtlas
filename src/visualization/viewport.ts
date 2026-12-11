import type { Box, PlacedMap, Point } from './types';

export interface Camera extends Point {
    scale: number;
}

export interface Size {
    width: number;
    height: number;
}

export function fitCamera(size: Size, layout: PlacedMap): Camera {
    const horizontalMargin = size.width < 540 ? 14 : 32;
    const availableWidth = Math.max(50, size.width - 2 * horizontalMargin);
    const availableHeight = Math.max(50, size.height - 100);
    const scale = Math.min(1.35, availableWidth / layout.width, availableHeight / layout.height);

    return {
        scale,
        x: (size.width - layout.width * scale) / 2,
        y: (size.height - layout.height * scale) / 2 - 3,
    };
}

export function zoomCamera(camera: Camera, amount: number, anchor: Point): Camera {
    const scale = Math.min(5, Math.max(0.08, camera.scale * amount));
    const ratio = scale / camera.scale;

    return {
        scale,
        x: anchor.x + (camera.x - anchor.x) * ratio,
        y: anchor.y + (camera.y - anchor.y) * ratio,
    };
}

export function focusCamera(size: Size, box: Box, camera: Camera): Camera {
    const scale = Math.max(camera.scale, Math.min(1.25, size.width / (box.width + 95)));

    return {
        scale,
        x: size.width / 2 - (box.x + box.width / 2) * scale,
        y: size.height / 2 - (box.y + box.height / 2) * scale,
    };
}
