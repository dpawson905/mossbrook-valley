import { Box3, Ray, Vector3, type Vector4 } from 'three';
import type { Snapshot } from '../api/types';
import { cabinLevel } from '../world/community';
import { cabinRoofHeight } from './models/cabin';
import { stallFootprint } from '../world/market';
import { type Terrain } from '../world/terrain';
import { OBJECT_HEIGHT } from './models/library';

interface Obstacle {
    x: number;
    z: number;
    volume: Box3;
}

export function obstructions(snapshot: Snapshot, terrain: Terrain): Obstacle[] {
    const result: Obstacle[] = [];
    const add = (x: number, z: number, w: number, d: number, height: number) => {
        const y = terrain.groundHeight(x, z);
        result.push({
            x,
            z,
            volume: new Box3(new Vector3(x - w, y - 0.2, z - d), new Vector3(x + w, y + height, z + d)),
        });
    };
    for (const object of snapshot.objects) {
        const { kind, width, depth } = object;
        const x = object.x + width / 2,
            z = object.z + depth / 2;
        if (kind === 'apple_tree' || kind === 'broadleaf' || kind === 'fir') {
            add(x, z, 0.96, 0.96, OBJECT_HEIGHT[kind]);
        } else if (kind === 'tent') {
            add(x, z, 1.58, 1.54, 2.65);
        } else if (
            kind === 'cabin' ||
            kind === 'coop' ||
            kind === 'barn' ||
            kind === 'lumber_yard' ||
            kind === 'greenhouse' ||
            kind === 'riverside_gazebo' ||
            kind === 'well' ||
            kind === 'summer_parasol'
        ) {
            const top =
                kind === 'cabin'
                    ? cabinRoofHeight(cabinLevel(snapshot, object))
                    : kind === 'barn' && width * depth === 12
                      ? 3.68
                      : OBJECT_HEIGHT[kind];
            add(x, z, width / 2 + 0.21, depth / 2 + 0.21, top);
        }
    }
    const stall = stallFootprint(snapshot.world);
    if (stall)
        add(stall.x + stall.width / 2, stall.z + stall.depth / 2, stall.width / 2 + 0.08, stall.depth / 2 + 0.1, 2.3);
    return result;
}

const path = new Ray();
const contact = new Vector3();

/** At the start of Find, look past the nearest edge of a roof or tree.
 * Keep the current heading if possible. In a tight corner rely on the cutaway. */
export function findViewTurn(
    blockers: readonly Obstacle[],
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    distance: number,
) {
    path.origin.set(x, y, z);
    const flat = Math.cos(pitch);
    const up = Math.sin(pitch);
    const clear = (angle: number) => {
        path.direction.set(Math.sin(angle) * flat, up, Math.cos(angle) * flat);
        for (const ob of blockers) {
            if (Math.abs(ob.x - x) > 16 || Math.abs(ob.z - z) > 16) continue;
            if (path.intersectBox(ob.volume, contact) && contact.distanceTo(path.origin) <= distance) return false;
        }
        return true;
    };
    if (clear(yaw)) return 0;
    for (let i = 1; i <= 6; i++) {
        const turn = (i * Math.PI) / 12;
        if (clear(yaw - turn)) return -turn;
        if (clear(yaw + turn)) return turn;
    }
    return 0;
}

/** An entire obstructing instance fades as one, including its window glass and lamps.
 * Keep these uniforms stable so no matrix buffer or material needs to be rebuilt mid-turn. */
export class Sightline {
    readonly slots = Array.from({ length: 4 }, () => new Vector3(-20, -20, 0));
    private readonly active = new Set<Vector3>();

    update(blockers: readonly Obstacle[], eye: Vector3, focus: Vector4, dt: number, follow: boolean) {
        const slots = this.slots,
            active = this.active;
        active.clear();
        path.origin.set(focus.x, focus.y, focus.z);
        path.direction.subVectors(eye, path.origin);
        const length = path.direction.length();
        path.direction.normalize();
        if (follow) {
            for (const ob of blockers) {
                if (Math.abs(ob.x - focus.x) > 16 || Math.abs(ob.z - focus.z) > 16) continue;
                if (!path.intersectBox(ob.volume, contact)) continue;
                const along = contact.distanceTo(path.origin);
                // Do not blank out the object a player is actively approaching or inspecting.
                if (along > length + 0.48 || (along < 0.3 && !ob.volume.containsPoint(eye))) continue;
                if (
                    ob.volume.containsPoint(path.origin) &&
                    (ob.x - focus.x) * path.direction.x + (ob.z - focus.z) * path.direction.z < 0.18
                )
                    continue;
                let slot = slots.find((v) => v.x === ob.x && v.y === ob.z);
                if (!slot) {
                    slot = slots.find((v) => v.z === 0 && !active.has(v));
                    if (!slot) continue;
                    slot.set(ob.x, ob.z, 0);
                }
                active.add(slot);
                if (active.size === slots.length) break;
            }
        }
        for (const v of slots) v.z = active.has(v) ? Math.min(1, v.z + dt * 6.5) : Math.max(0, v.z - dt * 5);
    }
    hidden(x: number, z: number) {
        return this.slots.some((v) => v.z > 0.54 && v.x === x && v.y === z);
    }
}
export const lineOfSight = new Sightline();
