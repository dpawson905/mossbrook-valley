import { day } from '../../world/daylight';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, PlaneGeometry, Vector3 } from 'three';
import type { FishKind, Snapshot, Swimmer } from '../../api/types';
import { serverNow } from '../../state/garden';
import { runtime } from '../../state/runtime';
import { bobberAt } from '../../world/angling';
import { smoothstep } from '../../world/random';
import type { Terrain } from '../../world/terrain';
import { inOutdoorView } from '../frustum';
import { sceneMaterials } from '../materials';
import { fishShadowMaterial, prefersReducedMotion, swimmingMaterial } from '../creek/materials';
import { buildFish } from '../models/creek';
import { fishModel, fishSize, inView, RETURN_FADE, routeFor, type SwimPose } from './shoals';

import { swimmer, swimByLine } from './current';
import { rodsByFish } from './neighbor';

const KINDS: FishKind[] = [
    'brook_trout',
    'bluegill',
    'perch',
    'golden_koi',
    'sea_bass',
    'red_snapper',
    'butterflyfish',
    'arctic_char',
    'snow_koi',
    'cod',
];

function buildShoals(stock: readonly Swimmer[]) {
    const bodyMaterial = swimmingMaterial();
    const shadowMap = sceneMaterials().blob.map;
    const shade = shadowMap ? fishShadowMaterial(shadowMap) : null;
    const shadows = shade
        ? new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade, stock.length)
        : null;
    if (shadows) {
        shadows.visible = false;
        shadows.renderOrder = 1.75;
        shadows.frustumCulled = false;
        shadows.instanceMatrix.setUsage(DynamicDrawUsage);
    }
    const schools = KINDS.flatMap((kind) => {
        const positions = stock.flatMap((f, i) => (f.kind === kind ? [i] : []));
        if (!positions.length) return [];
        const geometry = buildFish(fishModel(kind)).solid;
        if (!geometry) return [];
        const tail = new InstancedBufferAttribute(new Float32Array(positions.length * 3), 3).setUsage(DynamicDrawUsage);
        geometry.setAttribute('swim', tail);
        const mesh = new InstancedMesh(geometry, bodyMaterial, positions.length);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.visible = false;
        return [{ kind, mesh, tail, positions }];
    });
    return {
        schools,
        bodyMaterial,
        shadows,
        shade,
        heads: stock.map(swimmer),
        visible: new Map<number, SwimPose>(),
        dummy: new Object3D(),
        screen: new Vector3(),
        clock: 0,
        noise: -Infinity,
    };
}

/** A single instanced population for freshwater, pond and sea. The atlas excludes changing availability. */
export function LivingWater({ terrain, snapshot }: { terrain: Terrain; snapshot: Snapshot }) {
    const stock = snapshot.world.shoals!;
    const line = snapshot.fishing.cast;
    const target = line && line.swimmer_id ? bobberAt(terrain, line) : null;
    const atlas = stock.map((f) => f.id + ':' + f.kind).join(',');
    const bank = useMemo(() => buildShoals(stock), [atlas, terrain]);
    useEffect(() => {
        inView.set(terrain, bank.visible);
        return () => {
            if (inView.get(terrain) === bank.visible) inView.delete(terrain);
            for (const { mesh } of bank.schools) {
                mesh.geometry.dispose();
                mesh.dispose();
            }
            bank.bodyMaterial.dispose();
            bank.shade?.dispose();
            bank.shadows?.geometry.dispose();
            bank.shadows?.dispose();
        };
    }, [terrain, bank]);

    useFrame(({ camera }, dt) => {
        const { schools, heads, visible, shadows, shade, dummy, screen } = bank;
        const now = serverNow();
        const { focusX, focusZ, span } = runtime.view;
        const range = Math.max(13, Math.min(32, span * 0.75 + 8));
        const calm = prefersReducedMotion();
        const { sunDirection, overcast } = day;
        const sunY = Math.max(0.55, sunDirection.y);
        const noise = runtime.disturbance;
        const startled = !calm && noise.at - bank.noise > 490 && performance.now() - noise.at < 640;
        if (startled) bank.noise = noise.at;
        if (Math.abs(now - bank.clock) > 2) bank.clock = now;
        else bank.clock += dt + (now - bank.clock - dt) * Math.min(1, dt * 1.5);
        const rods = rodsByFish(terrain);
        let shadowCount = 0;
        visible.clear();
        for (const { mesh, tail, positions } of schools) {
            let count = 0;
            for (const i of positions) {
                const fish = stock[i],
                    motion = heads[i];
                if (fish.returns_at != null && fish.returns_at > now) {
                    motion.comingBack = fish.returns_at;
                    motion.line = null;
                    motion.released = -Infinity;
                    motion.retreat.length = 0;
                    motion.phase = null;
                    motion.offset = 0;
                    continue;
                }
                const hooked = fish.id === line?.swimmer_id;
                if (!hooked && (fish.x - focusX) ** 2 + (fish.z - focusZ) ** 2 > range * range) continue;
                const route = routeFor(terrain, fish);
                if (!route) continue;
                const { body } = motion;
                if (startled && Math.hypot(body.x - noise.x, body.z - noise.z) < 2.9) motion.shiedAt = now;
                const elapsed = now - motion.shiedAt;
                const dart =
                    elapsed > 0 && elapsed < 4.6
                        ? smoothstep(0, 0.47, elapsed) * (1 - smoothstep(0.5, 4.6, elapsed))
                        : 0;
                const size = fishSize(fish.length_cm);
                const neighbor = !hooked && fish.busy ? rods.get(fish.id) : undefined;
                swimByLine(
                    motion,
                    route,
                    now,
                    bank.clock + dart * 1.5,
                    hooked ? line : (neighbor?.line ?? null),
                    hooked ? target : (neighbor ?? null),
                    size,
                );
                const returned = now - motion.comingBack;
                const rise = returned >= RETURN_FADE ? 1 : smoothstep(0, RETURN_FADE, returned);
                const length = size * rise;
                if (!length) continue;
                const depth = Math.max(0, body.y - body.floor - 0.12) * (1 - rise);
                if (inOutdoorView(body.x, body.y - depth, body.z, length)) {
                    dummy.position.set(body.x, body.y - depth, body.z);
                    dummy.rotation.set(0, body.yaw, 0);
                    dummy.scale.setScalar(length);
                    dummy.updateMatrix();
                    mesh.setMatrixAt(count, dummy.matrix);
                    tail.setXYZ(
                        count++,
                        bank.clock * 7 + route.seed + dart * 10,
                        calm ? 0.13 : dart * 0.45 + 0.61,
                        0.17 * Math.sin(bank.clock * 1.2 + route.seed),
                    );
                    screen.copy(dummy.position).project(camera);
                    if (rise > 0.8 && Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1 && Math.abs(screen.z) <= 1)
                        visible.set(fish.id, body);
                }
                if (shadows && !route.ocean) {
                    const high = body.y - body.floor;
                    dummy.position.set(
                        body.x - (sunDirection.x * high) / sunY,
                        body.floor + 0.012,
                        body.z - (sunDirection.z * high) / sunY,
                    );
                    if (!inOutdoorView(dummy.position.x, dummy.position.y, dummy.position.z, length)) continue;
                    dummy.rotation.set(0, body.yaw, 0);
                    dummy.scale.set(length * 1.25, 1, length * 0.51);
                    dummy.updateMatrix();
                    shadows.setMatrixAt(shadowCount++, dummy.matrix);
                }
            }
            mesh.count = count;
            mesh.visible = count > 0;
            if (count) {
                mesh.instanceMatrix.needsUpdate = true;
                tail.needsUpdate = true;
            }
        }
        if (shadows && shade) {
            shade.opacity = 0.33 * (1 - overcast * 0.55) * Math.min(1, Math.max(0.35, sunDirection.y * 2.5));
            shadows.count = shadowCount;
            shadows.visible = !!shadowCount;
            if (shadowCount) shadows.instanceMatrix.needsUpdate = true;
        }
    });

    return (
        <>
            {bank.schools.map((s) => (
                <primitive key={s.kind} object={s.mesh} />
            ))}
            {bank.shadows && <primitive object={bank.shadows} />}
        </>
    );
}
