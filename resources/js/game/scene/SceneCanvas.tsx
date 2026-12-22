import { Canvas, type CanvasProps, type GLProps } from '@react-three/fiber';
import { createContext, useEffect, useRef, useState } from 'react';
import { WebGLRenderer } from 'three';
import { GraphicsUnavailable } from '../world/renderFailure';

function openContext(canvas: HTMLCanvasElement, antialias: boolean) {
    try {
        return canvas.getContext('webgl2', {
            alpha: true,
            antialias,
            powerPreference: antialias ? 'high-performance' : 'default',
        });
    } catch {
        return null;
    }
}

// Negotiate on the actual canvas. A separate probe would consume another GPU context on phones.
function renderer(recovering: boolean): GLProps {
    return ({ canvas }) => {
        if (!(canvas instanceof HTMLCanvasElement)) throw new GraphicsUnavailable();
        const context = (recovering ? null : openContext(canvas, true)) ?? openContext(canvas, false);
        if (!context || context.isContextLost() || !context.getContextAttributes()) throw new GraphicsUnavailable();
        return new WebGLRenderer({ canvas, context, alpha: true });
    };
}
const initialRenderer = renderer(false);
const recoveryRenderer = renderer(true);
export const GraphicsRecovery = createContext(false);

export function SceneCanvas(props: Omit<CanvasProps, 'ref' | 'gl'>) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [mode, setMode] = useState<'normal' | 'recovery' | 'failed'>('normal');
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        // Three often restores the original canvas. Try one lighter replacement if the loss persists.
        let timer: number | undefined;
        const clear = () => window.clearTimeout(timer);
        const onLoss = () => {
            clear();
            timer = window.setTimeout(() => setMode(mode === 'normal' ? 'recovery' : 'failed'), 4000);
        };
        canvas.addEventListener('webglcontextlost', onLoss);
        canvas.addEventListener('webglcontextrestored', clear);
        return () => {
            clear();
            canvas.removeEventListener('webglcontextlost', onLoss);
            canvas.removeEventListener('webglcontextrestored', clear);
        };
    }, [mode]);
    if (mode === 'failed') throw new GraphicsUnavailable();
    const recovering = mode === 'recovery';
    return (
        <Canvas {...props} ref={ref} key={mode} gl={recovering ? recoveryRenderer : initialRenderer}>
            <GraphicsRecovery.Provider value={recovering}>{props.children}</GraphicsRecovery.Provider>
        </Canvas>
    );
}
