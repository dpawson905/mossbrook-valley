// Keep this module independent of Three. A failed scene download must still have a recovery screen.
export class GraphicsUnavailable extends Error {
    constructor() {
        super('The browser could not provide a WebGL 2 context.');
    }
}

export type RenderFailure = 'graphics' | 'download' | 'scene';

export function renderFailure(error: unknown): RenderFailure {
    if (error instanceof GraphicsUnavailable) return 'graphics';
    if (
        error instanceof Error &&
        /dynamically imported module|importing a module script failed|loading chunk .* failed|unable to preload css|error loading dynamically imported/i.test(
            error.message,
        )
    )
        return 'download';
    return 'scene';
}
