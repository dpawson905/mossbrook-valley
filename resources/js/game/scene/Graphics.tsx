import { useFrame, useThree } from '@react-three/fiber';
import { useContext, useLayoutEffect, useMemo } from 'react';
import { setState, useGame } from '../state/store';
import { GraphicsRecovery } from './SceneCanvas';
import { FrameBudget, renderBudget } from './quality';

export function Graphics({ onDensity }: { onDensity: (value: number) => void }) {
    const recovering = useContext(GraphicsRecovery);
    const choice = useGame((s) => s.settings.graphics) ?? 'auto';
    const preference = recovering && choice === 'auto' ? 'light' : choice;
    const gl = useThree((s) => s.gl);
    const width = useThree((s) => s.size.width);
    const height = useThree((s) => s.size.height);
    const device = useMemo(
        () => ({
            texture: gl.capabilities.maxTextureSize,
            samplers: gl.capabilities.maxTextures,
            cores: navigator.hardwareConcurrency || 6,
            touch: matchMedia('(pointer: coarse)').matches,
            ratio: window.devicePixelRatio,
        }),
        [gl],
    );
    const budget = useMemo(() => new FrameBudget(device, preference), [device, preference]);
    const apply = () => {
        const target = renderBudget(width, height, { ...device, ratio: window.devicePixelRatio }, budget.tier);
        if (width > 0 && height > 0) onDensity(target.dpr);
        setState({ quality: budget.tier, shadowPixels: target.shadow });
    };
    useLayoutEffect(apply, [onDensity, budget, device, width, height]);
    useFrame((_, delta) => {
        if (budget.record(delta, document.hidden)) apply();
    }, -3);
    return null;
}
