import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Object3D, type InstancedMesh } from 'three';

import { seeded, smoothstep } from '../../world/random';
import { sceneMaterials } from '../materials';
import { buildDriftFleck, buildDriftLeaf } from '../models/creek';
import { rockClearance, type Creek } from './creek';
import { prefersReducedMotion } from './materials';

const LEAVES = 10;
const FLECKS = 16;
const LEAF_TINTS = [0xd9a441, 0xc9682e, 0x9fbf4a, 0xe0c060, 0xb5522a, 0x86b04a] as const;
const FLECK_TINTS = [0xffffff, 0xf1fbff, 0xfffbea] as const;
const FADE = 0.9;
/** How near a stone a leaf starts to be eased off it, how briskly, and how far it wanders on its own. */
const BRUSH = 0.11;
const BRUSH_SPEED = 0.16;
const WANDER = 0.014;

/** Something small afloat, carried wherever the current takes it. */
interface Mote {
    leaf: boolean;
    s: number;
    n: number;
    turn: number;
    spin: number;
    size: number;
    age: number;
    life: number;
    /** Seconds spent going nowhere, pinned against a rock or adrift in a dead pool. */
    stalled: number;
    /** Counts down once it is on its way out, so it shrinks away rather than vanishing. */
    leaving: number;
}

const current = { along: 0, across: 0 };
const point = { x: 0, z: 0 };
const dummy = new Object3D();
const color = new Color();

/**
 * A few leaves and flecks of foam riding the surface. They follow the same solved current the water
 * shader draws, so they swing round the rocks and make the flow readable at a glance.
 */
export function Drift({ creek }: { creek: Creek }) {
    const materials = sceneMaterials();
    const leafGeometry = useMemo(() => buildDriftLeaf().solid, []);
    const fleckGeometry = useMemo(() => buildDriftFleck().glass, []);
    const leaves = useRef<InstancedMesh>(null);
    const flecks = useRef<InstancedMesh>(null);

    const drift = useMemo(() => {
        const { channel } = creek;
        const random = seeded(8821);
        const from = Math.max(channel.inland[0], channel.alongAt(-2));
        const to = Math.min(channel.inland[1], channel.alongAt(channel.terrain.width + 2));

        const launch = (mote: Mote, anywhere: boolean): void => {
            for (let attempt = 0; attempt < 8; attempt++) {
                // After the first scatter, new arrivals mostly come in from upstream.
                const along = anywhere || random() < 0.35 ? random() : random() * 0.25;
                mote.s = from + (to - from - 1) * along;
                mote.n = (random() - 0.5) * 1.3;
                if (channel.depthAt(mote.s, mote.n) > 0.1 && rockClearance(creek, mote.s, mote.n) > 0.16) {
                    break;
                }
            }
            mote.turn = random() * Math.PI * 2;
            mote.spin = (random() - 0.5) * 0.9;
            mote.size = mote.leaf ? 0.8 + random() * 0.5 : 0.7 + random() * 0.9;
            mote.age = anywhere ? FADE : 0;
            mote.life = 25 + random() * 40;
            mote.stalled = 0;
            mote.leaving = 0;
        };
        const motes = Array.from({ length: LEAVES + FLECKS }, (_, index): Mote => {
            const mote: Mote = {
                leaf: index < LEAVES,
                s: 0,
                n: 0,
                turn: 0,
                spin: 0,
                size: 1,
                age: 0,
                life: 0,
                stalled: 0,
                leaving: 0,
            };
            launch(mote, true);
            return mote;
        });
        return { motes, launch, to };
    }, [creek]);

    useEffect(() => {
        for (const [mesh, tints, count] of [
            [leaves.current, LEAF_TINTS, LEAVES],
            [flecks.current, FLECK_TINTS, FLECKS],
        ] as const) {
            for (let index = 0; mesh && index < count; index++) {
                mesh.setColorAt(index, color.setHex(tints[index % tints.length]));
            }
            if (mesh?.instanceColor) {
                mesh.instanceColor.needsUpdate = true;
            }
        }
    }, []);
    useEffect(
        () => () => {
            leafGeometry?.dispose();
            fleckGeometry?.dispose();
        },
        [leafGeometry, fleckGeometry],
    );

    useFrame((_, rawDelta) => {
        const { channel, flow } = creek;
        const dt = Math.min(rawDelta, 0.05) * (prefersReducedMotion() ? 0.3 : 1);
        for (let index = 0; index < drift.motes.length; index++) {
            const mote = drift.motes[index];
            flow.sample(mote.s, mote.n, current);
            // The current already parts round every stone. A leaf carried into the slack water against
            // one is eased off it, and a little wander of its own tips it to one side or the other.
            let easeS = 0;
            let easeN = Math.sin(mote.age * 0.7 + mote.spin * 9) * WANDER;
            for (const rock of creek.rockIndex.near(mote.s)) {
                const ds = mote.s - rock.s;
                const dn = mote.n - rock.n;
                const apart = Math.hypot(ds, dn);
                const slack = 1 - Math.max(0, apart - rock.radius) / BRUSH;
                if (slack > 0) {
                    easeS += (ds / Math.max(apart, 1e-3)) * slack * BRUSH_SPEED;
                    easeN += (dn / Math.max(apart, 1e-3)) * slack * BRUSH_SPEED;
                }
            }
            mote.s += (current.along + easeS) * dt;
            mote.n += (current.across + easeN) * dt;
            mote.turn += (mote.spin + current.across * 2) * dt;
            mote.age += dt;
            mote.stalled = Math.hypot(current.along + easeS, current.across + easeN) < 0.04 ? mote.stalled + dt : 0;

            const spent =
                mote.age > mote.life ||
                mote.stalled > 6 ||
                mote.s > drift.to ||
                channel.depthAt(mote.s, mote.n) < 0.03 ||
                rockClearance(creek, mote.s, mote.n) < 0;
            if (spent || mote.leaving > 0) {
                mote.leaving += dt;
                if (mote.leaving >= FADE) {
                    drift.launch(mote, false);
                }
            }

            const mesh = mote.leaf ? leaves.current : flecks.current;
            if (!mesh) {
                continue;
            }
            channel.toWorld(mote.s, mote.n, point);
            dummy.position.set(point.x, channel.levelAt(mote.s) + 0.004, point.z);
            dummy.rotation.set(0, mote.turn, 0);
            dummy.scale.setScalar(mote.size * smoothstep(0, FADE, mote.age) * (1 - mote.leaving / FADE) + 1e-4);
            dummy.updateMatrix();
            mesh.setMatrixAt(mote.leaf ? index : index - LEAVES, dummy.matrix);
        }
        if (leaves.current) {
            leaves.current.instanceMatrix.needsUpdate = true;
        }
        if (flecks.current) {
            flecks.current.instanceMatrix.needsUpdate = true;
        }
    });

    return (
        <>
            {leafGeometry && (
                <instancedMesh ref={leaves} args={[leafGeometry, materials.world, LEAVES]} frustumCulled={false} />
            )}
            {fleckGeometry && (
                <instancedMesh
                    ref={flecks}
                    args={[fleckGeometry, materials.glass, FLECKS]}
                    frustumCulled={false}
                    // Clear bubbles must be drawn over the water they float on.
                    renderOrder={2.5}
                />
            )}
        </>
    );
}
