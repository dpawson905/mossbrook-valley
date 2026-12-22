import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Object3D, type InstancedMesh } from 'three';

import { onCue } from '../state/cues';
import { runtime } from '../state/runtime';
import type { Terrain } from '../world/terrain';
import { prefersReducedMotion } from './creek/materials';
import { Sculpt } from './geometry/sculpt';
import { sceneMaterials } from './materials';

/** A fixed pool, reused oldest-first, so petting a whole barn never grows the scene. */
const CAPACITY = 18;
const TINTS = [0xff6f8f, 0xff94ab, 0xf2557a, 0xffb3c4] as const;

interface Heart {
    /** Negative while it waits its turn to appear. */
    age: number;
    life: number;
    x: number;
    y: number;
    z: number;
    drift: number;
    phase: number;
    size: number;
}

function heartGeometry() {
    const m = new Sculpt(7);
    for (const side of [1, -1]) {
        m.orb(0.5, 0xffffff, { at: [side * 0.36, 0.2, 0], scale: [1, 1, 0.6] });
    }
    m.cone(0.74, 0.95, 0xffffff, {
        at: [0, -0.36, 0],
        rot: [Math.PI, 0, 0],
        scale: [1, 1, 0.6],
        sides: 12,
        flat: false,
    });
    return m.build().solid;
}

const dummy = new Object3D();
const tint = new Color();

/** Little hearts that float up from an animal when it is petted. */
export function Hearts({ terrain }: { terrain: Terrain }) {
    const mesh = useRef<InstancedMesh>(null);
    const geometry = useMemo(heartGeometry, []);
    useEffect(() => () => geometry?.dispose(), [geometry]);
    const pool = useRef<{ hearts: Heart[]; next: number; live: boolean }>({ hearts: [], next: 0, live: false });

    useEffect(() => {
        const state = pool.current;
        state.hearts = Array.from({ length: CAPACITY }, () => ({
            age: 9,
            life: 0,
            x: 0,
            y: 0,
            z: 0,
            drift: 0,
            phase: 0,
            size: 0,
        }));
        const target = mesh.current;
        if (target) {
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            for (let index = 0; index < CAPACITY; index++) {
                target.setMatrixAt(index, dummy.matrix);
                target.setColorAt(index, tint.setHex(TINTS[index % TINTS.length]));
            }
            target.instanceMatrix.needsUpdate = true;
            if (target.instanceColor) {
                target.instanceColor.needsUpdate = true;
            }
        }
        return onCue((cue) => {
            if (cue.kind !== 'pet') {
                return;
            }
            // One at the touch, then a small flurry once the server has it on record.
            const wanted = cue.phase === 'begin' ? 1 : prefersReducedMotion() ? 1 : 4;
            const floor = terrain.walkHeight(cue.x, cue.z) + cue.lift;
            for (let i = 0; i < wanted; i++) {
                const heart = state.hearts[state.next];
                state.next = (state.next + 1) % CAPACITY;
                heart.age = -i * 0.13;
                heart.life = 1.25 + Math.random() * 0.4;
                heart.x = cue.x + (Math.random() - 0.5) * 0.3;
                heart.y = floor + Math.random() * 0.1;
                heart.z = cue.z + (Math.random() - 0.5) * 0.3;
                heart.drift = 0.05 + Math.random() * 0.06;
                heart.phase = Math.random() * Math.PI * 2;
                heart.size = 0.075 + Math.random() * 0.035;
            }
            state.live = true;
        });
    }, [terrain]);

    useFrame((_, rawDelta) => {
        const state = pool.current;
        const target = mesh.current;
        if (!target || !state.live) {
            return;
        }
        const delta = Math.min(rawDelta, 0.05);
        let live = false;
        for (const [index, heart] of state.hearts.entries()) {
            if (heart.age < heart.life) {
                heart.age += delta;
                live = true;
            }
            const t = heart.age / heart.life;
            if (heart.age <= 0 || t >= 1) {
                dummy.scale.setScalar(0);
            } else {
                // Pop in, drift up with a slow sway, and shrink away at the top.
                const swell = Math.min(1, t * 7) * (t > 0.7 ? (1 - t) / 0.3 : 1);
                const sway = Math.sin(heart.phase + heart.age * 3.2) * heart.drift;
                dummy.position.set(heart.x + sway, heart.y + t * 0.85, heart.z + sway * 0.6);
                dummy.rotation.set(0, runtime.view.azimuth, Math.sin(heart.phase + heart.age * 2.4) * 0.22);
                dummy.scale.setScalar(heart.size * swell);
            }
            dummy.updateMatrix();
            target.setMatrixAt(index, dummy.matrix);
        }
        state.live = live;
        target.instanceMatrix.needsUpdate = true;
    });

    if (!geometry) {
        return null;
    }
    return (
        <instancedMesh
            ref={mesh}
            args={[geometry, sceneMaterials().spark, CAPACITY]}
            frustumCulled={false}
            renderOrder={8}
        />
    );
}
