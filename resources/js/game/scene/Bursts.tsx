import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, IcosahedronGeometry, Object3D, type InstancedMesh } from 'three';

import { onCue, type Cue, type CueKind } from '../state/cues';
import type { Terrain } from '../world/terrain';
import { prefersReducedMotion } from './creek/materials';
import { sceneMaterials } from './materials';

/** A fixed pool: the oldest particle is reused once every slot is busy, so the scene never grows. */
const CAPACITY = 80;

interface Recipe {
    count: number;
    colors: readonly number[];
    /** Outward and upward launch speeds, tiles per second. */
    spread: readonly [number, number];
    rise: readonly [number, number];
    gravity: number;
    life: number;
    size: number;
}

/** Petting answers with hearts of its own, drawn by `Hearts`. */
const RECIPES: Record<Exclude<CueKind, 'pet'>, Recipe> = {
    water: {
        count: 14,
        colors: [0x7cc8f4, 0xbfe6fb, 0x58b4ee, 0xe8f7ff],
        spread: [0.35, 1.1],
        rise: [1.5, 2.7],
        gravity: 7,
        life: 0.7,
        size: 0.042,
    },
    harvest: {
        count: 12,
        colors: [0xffe08a, 0xfff3c0, 0xf7c64a, 0xffffff],
        spread: [0.15, 0.6],
        rise: [0.7, 1.5],
        gravity: 0.6,
        life: 0.95,
        size: 0.04,
    },
    gather: {
        count: 10,
        colors: [0xcaa56a, 0x86bd52, 0xa7a199, 0xe4c06a],
        spread: [0.5, 1.2],
        rise: [1.1, 2.1],
        gravity: 6,
        life: 0.65,
        size: 0.045,
    },
    chop: {
        count: 16,
        colors: [0xb9783f, 0xe6bd7c, 0x8a5632, 0x74b046],
        spread: [0.6, 1.6],
        rise: [1.2, 2.6],
        gravity: 6.5,
        life: 0.8,
        size: 0.055,
    },
    plant: {
        count: 9,
        colors: [0x6b4630, 0x7a5238, 0x86bd52, 0x573623],
        spread: [0.25, 0.7],
        rise: [0.7, 1.4],
        gravity: 5,
        life: 0.55,
        size: 0.045,
    },
    till: {
        count: 14,
        colors: [0x6b4630, 0x7a5238, 0x573623, 0x8a6244],
        spread: [0.4, 1],
        rise: [0.8, 1.7],
        gravity: 5.5,
        life: 0.6,
        size: 0.055,
    },
    collect: {
        count: 8,
        colors: [0xfffaf0, 0xffe08a, 0xf5e6c4, 0xffffff],
        spread: [0.15, 0.5],
        rise: [0.6, 1.3],
        gravity: 1.2,
        life: 0.8,
        size: 0.036,
    },
    light: {
        count: 9,
        colors: [0xffd27a, 0xfff0b8, 0xffb347],
        spread: [0.1, 0.45],
        rise: [0.4, 1],
        gravity: -0.4,
        life: 0.9,
        size: 0.03,
    },
};

interface Particle {
    age: number;
    life: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    gravity: number;
    size: number;
    floor: number;
}

const dummy = new Object3D();
const tint = new Color();

/** Splashes, soil puffs and sparkles that answer an action, all in one instanced draw. */
export function Bursts({ terrain }: { terrain: Terrain }) {
    const mesh = useRef<InstancedMesh>(null);
    const geometry = useMemo(() => new IcosahedronGeometry(1, 0), []);
    useEffect(() => () => geometry.dispose(), [geometry]);

    const pool = useRef<{ particles: Particle[]; next: number; live: number }>({ particles: [], next: 0, live: 0 });

    useEffect(() => {
        const state = pool.current;
        state.particles = Array.from({ length: CAPACITY }, () => ({
            age: 1,
            life: 0,
            x: 0,
            y: 0,
            z: 0,
            vx: 0,
            vy: 0,
            vz: 0,
            gravity: 0,
            size: 0,
            floor: 0,
        }));
        const target = mesh.current;
        if (target) {
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            for (let index = 0; index < CAPACITY; index++) {
                target.setMatrixAt(index, dummy.matrix);
                target.setColorAt(index, tint.setHex(0xffffff));
            }
            target.instanceMatrix.needsUpdate = true;
        }

        const burst = (cue: Cue) => {
            if (cue.phase !== 'done' || cue.kind === 'pet' || !mesh.current) {
                return;
            }
            const recipe = RECIPES[cue.kind];
            const floor = terrain.groundHeight(cue.x, cue.z);
            // Anyone who asks for less motion still gets an answer, just a quieter one.
            const count = prefersReducedMotion() ? Math.ceil(recipe.count / 3) : recipe.count;
            for (let i = 0; i < count; i++) {
                const index = state.next;
                state.next = (state.next + 1) % CAPACITY;
                const particle = state.particles[index];
                const angle = Math.random() * Math.PI * 2;
                const speed = recipe.spread[0] + Math.random() * (recipe.spread[1] - recipe.spread[0]);
                particle.age = 0;
                particle.life = recipe.life * (0.75 + Math.random() * 0.5);
                particle.x = cue.x + Math.cos(angle) * 0.12;
                particle.y = floor + cue.lift + Math.random() * 0.12;
                particle.z = cue.z + Math.sin(angle) * 0.12;
                particle.vx = Math.cos(angle) * speed;
                particle.vy = recipe.rise[0] + Math.random() * (recipe.rise[1] - recipe.rise[0]);
                particle.vz = Math.sin(angle) * speed;
                particle.gravity = recipe.gravity;
                particle.size = recipe.size * (0.7 + Math.random() * 0.6);
                particle.floor = floor + 0.03;
                mesh.current.setColorAt(index, tint.setHex(recipe.colors[i % recipe.colors.length]));
            }
            state.live = CAPACITY;
            if (mesh.current.instanceColor) {
                mesh.current.instanceColor.needsUpdate = true;
            }
        };
        return onCue(burst);
    }, [terrain]);

    useFrame((_, rawDelta) => {
        const state = pool.current;
        const target = mesh.current;
        if (!target || state.live === 0) {
            return;
        }
        const delta = Math.min(rawDelta, 0.05);
        let live = 0;
        for (const [index, particle] of state.particles.entries()) {
            if (particle.age >= particle.life) {
                dummy.scale.setScalar(0);
            } else {
                live++;
                particle.age += delta;
                particle.vy -= particle.gravity * delta;
                particle.x += particle.vx * delta;
                particle.y = Math.max(particle.floor, particle.y + particle.vy * delta);
                particle.z += particle.vz * delta;
                const fade = 1 - particle.age / particle.life;
                dummy.position.set(particle.x, particle.y, particle.z);
                dummy.scale.setScalar(particle.size * Math.min(1, fade * 2.2));
            }
            dummy.updateMatrix();
            target.setMatrixAt(index, dummy.matrix);
        }
        // One last pass after the final particle fades writes its zero scale, then the loop rests.
        state.live = live;
        target.instanceMatrix.needsUpdate = true;
    });

    return (
        <instancedMesh
            ref={mesh}
            args={[geometry, sceneMaterials().spark, CAPACITY]}
            frustumCulled={false}
            renderOrder={7}
        />
    );
}
