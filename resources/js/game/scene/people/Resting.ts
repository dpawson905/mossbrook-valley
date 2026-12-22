import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';
import type { Terrain } from '../../world/terrain';
import { BENCH_SEAT, FURNITURE_SINK, seatPose, type Seat } from '../../world/rest';

export type RestPose = { kind: Seat['kind']; weight: number };

export function settleIn() {
    let time = 0;
    let target: ReturnType<typeof seatPose> | null = null;
    let piece: Seat | null = null;
    const pose: RestPose = { kind: 'bench', weight: 0 };
    return {
        pose,
        update(body: Object3D, seat: Seat | null, terrain: Terrain, dt: number) {
            if (!seat && !piece) return;
            if (seat && piece !== seat) {
                target = seatPose(seat);
                piece = seat;
                pose.kind = seat.kind;
            }
            if (!target || !piece) return;
            const lying = pose.kind === 'hammock';
            time = MathUtils.clamp(time + Math.min(0.08, dt) * (seat ? (lying ? 1.46 : 1.76) : -3.45), 0, 1);
            const w = (pose.weight = MathUtils.smoothstep(time, 0, 1));
            if (!time) {
                piece = null;
                target = null;
                return;
            }
            const { x, z, yaw } = target;
            const turn = yaw - body.rotation.y;
            // A small lift as the farmer steps over the cloth or turns onto the seat.
            const ground = terrain.groundHeight(piece.x + piece.width / 2, piece.z + piece.depth / 2);
            const height = ground - FURNITURE_SINK + (lying ? 0.102 : BENCH_SEAT - 0.39);
            const t = body.position;
            t.x = MathUtils.lerp(t.x, x, w);
            t.z = MathUtils.lerp(t.z, z, w);
            t.y = MathUtils.lerp(t.y, height, w) + Math.sin(Math.PI * w) * (lying ? 0.17 : 0.029);
            body.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * MathUtils.smoothstep(time, 0, 0.83);
        },
    };
}

const up = new Vector3(0, 1, 0),
    pitch = new Vector3(1, 0, 0);

/** Joint rotations in the islander's own frame. Keep the idle clip's breathing and head motion. */
export function restingJoints(actor: Object3D) {
    const saved = new Map<Object3D, Quaternion>();
    const bind = (name: string) => {
        const bone = actor.getObjectByName(name)!;
        saved.set(bone, bone.quaternion.clone());
        return bone;
    };
    const pelvis = bind('Hips'),
        spine = bind('Spine'),
        neck = bind('Neck'),
        head = bind('Head');
    const pelvisPosition = new Vector3();
    const sides = ['Left', 'Right'].map((side, i) => ({
        sign: i ? -1 : 1,
        sole: new Quaternion(),
        thigh: bind(side + 'UpLeg'),
        calf: bind(side + 'Leg'),
        foot: bind(side + 'Foot'),
        arm: bind(side + 'Arm'),
        forearm: bind(side + 'ForeArm'),
    }));
    const model = new Quaternion(),
        parent = new Quaternion(),
        goal = new Quaternion(),
        delta = new Quaternion(),
        from = new Quaternion();
    const v = new Vector3(),
        to = new Vector3();
    let active = false;
    function tilt(bone: Object3D, angle: number) {
        bone.parent!.getWorldQuaternion(parent).premultiply(model);
        delta.setFromAxisAngle(pitch, angle);
        delta.multiply(parent).premultiply(parent.invert());
        bone.quaternion.premultiply(delta);
    }
    function bend(bone: Object3D, x: number, y: number, z: number, w: number) {
        bone.parent!.getWorldQuaternion(parent).premultiply(model);
        from.copy(parent).multiply(bone.quaternion);
        v.copy(up).applyQuaternion(from);
        delta.setFromUnitVectors(v, to.set(x, y, z).normalize());
        goal.copy(parent).invert().multiply(delta).multiply(from);
        bone.quaternion.slerp(goal, w);
    }
    return {
        restore() {
            if (!active) return;
            pelvis.position.copy(pelvisPosition);
            for (const [bone, q] of saved) bone.quaternion.copy(q);
            active = false;
        },
        apply({ kind, weight: w }: RestPose) {
            if (!w) return;
            active = true;
            actor.getWorldQuaternion(model).invert();
            const lying = kind === 'hammock';
            pelvisPosition.copy(pelvis.position);
            if (!lying) {
                // Anchor the hips to the planks while the idle clip keeps the shoulders breathing.
                pelvis.getWorldPosition(v);
                v.y = MathUtils.lerp(v.y, actor.getWorldPosition(to).y + 0.439, w);
                pelvis.position.copy(pelvis.parent!.worldToLocal(v));
            }
            for (const [bone, q] of saved) q.copy(bone.quaternion);
            for (const { foot, sole } of sides) foot.getWorldQuaternion(sole).premultiply(model);
            tilt(pelvis, (lying ? -1.29 : -0.11) * w);
            tilt(spine, (lying ? 0.15 : -0.052) * w);
            tilt(neck, (lying ? 0.08 : -0.03) * w);
            tilt(head, (lying ? 0.12 : 0.03) * w);
            for (const { sign: s, thigh, calf, foot, sole, arm, forearm } of sides) {
                bend(thigh, s * 0.15, lying ? 0.46 : -0.047, 1, w);
                bend(calf, -s * 0.065, lying ? 0.16 : -1, lying ? 1 : 0.16, w);
                // Hands can follow the body, but the soles should keep their own orientation.
                if (lying) sole.premultiply(delta.setFromAxisAngle(pitch, -1.47 * w));
                calf.getWorldQuaternion(parent).premultiply(model);
                foot.quaternion.copy(parent.invert()).multiply(sole);
                bend(arm, s * 0.27, lying ? -0.57 : -1, lying ? 1 : 0.15, w);
                bend(forearm, -s * 0.27, lying ? 0.09 : -1.02, 1, w);
            }
        },
    };
}
