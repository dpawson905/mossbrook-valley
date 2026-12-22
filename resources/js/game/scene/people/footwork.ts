import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three';

/** Use the clip's foot timing for sidesteps, keeping the knees forward and the soles level. */
export function footwork(actor: Object3D, unit: number) {
    const local = new Matrix4();
    const inverse = new Quaternion();
    function frame() {
        actor.updateWorldMatrix(true, false);
        local.copy(actor.matrixWorld).invert();
        actor.getWorldQuaternion(inverse).invert();
    }
    const position = (bone: Object3D, v: Vector3) =>
        v.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(local).multiplyScalar(unit);
    const rotation = (bone: Object3D) => bone.getWorldQuaternion(new Quaternion()).premultiply(inverse);
    frame();
    const startY = actor.position.y;
    const legs = ['Left', 'Right'].map((name) => {
        const thigh = actor.getObjectByName(name + 'UpLeg')!;
        const calf = actor.getObjectByName(name + 'Leg')!;
        const foot = actor.getObjectByName(name + 'Foot')!;
        foot.updateWorldMatrix(true, false);
        const ankle = position(foot, new Vector3());
        const hip = position(thigh, new Vector3());
        const knee = position(calf, new Vector3());
        const top = knee.clone().sub(hip);
        const bottom = ankle.clone().sub(knee);
        const a = top.length(),
            b = bottom.length();
        return {
            thigh,
            calf,
            foot,
            ankle,
            a,
            b,
            top: top.normalize(),
            bottom: bottom.normalize(),
            topRest: rotation(thigh),
            bottomRest: rotation(calf),
            sole: rotation(foot),
            saved: [thigh, calf, foot].map((bone) => ({ bone, q: bone.quaternion.clone() })),
        };
    });
    const hip = new Vector3(),
        target = new Vector3(),
        pole = new Vector3(),
        knee = new Vector3();
    const parent = new Quaternion(),
        thighQ = new Quaternion(),
        calfQ = new Quaternion();
    let mix = 0,
        side = 0,
        forward = 1;

    return {
        restore() {
            if (!mix) return;
            actor.position.y = startY;
            for (const leg of legs) for (const { bone, q } of leg.saved) bone.quaternion.copy(q);
        },
        step(dt: number, direction: number) {
            if (!direction && !mix) return;
            const dx = Math.sin(direction),
                dz = Math.cos(direction);
            const turning = Math.min(1, Math.abs(dx) * 1.36 + Math.max(0, -dz));
            const eased = 1 - Math.exp(-20 * dt);
            if (turning > 0.001) {
                side = mix ? MathUtils.lerp(side, dx, eased) : dx;
                forward = mix ? MathUtils.lerp(forward, dz, eased) : dz;
            }
            mix = MathUtils.lerp(mix, turning, eased);
            if (mix < 0.001) {
                mix = 0;
                return;
            }
            frame();
            const drop = 0.04 * Math.max(Math.abs(side), -0.64 * forward);
            for (const l of legs) {
                for (const { bone, q } of l.saved) q.copy(bone.quaternion);
                l.foot.updateWorldMatrix(true, false);
                position(l.thigh, hip);
                position(l.foot, target);
                const swing = MathUtils.clamp(target.z + 0.024, -0.15, 0.15);
                const spread = Math.sign(l.ankle.x) * 0.098 * Math.abs(side);
                target
                    .set(
                        l.ankle.x + spread + 0.57 * side * swing,
                        l.ankle.y + drop + Math.max(0, target.y - 0.106),
                        l.ankle.z + 0.026 + 0.8 * forward * swing,
                    )
                    .sub(hip);

                // Solve the thigh and calf in character space with a forward knee pole.
                const d = MathUtils.clamp(target.length(), Math.abs(l.a - l.b) + 0.001, l.a + l.b - 0.001);
                const along = (l.a * l.a - l.b * l.b + d * d) / (2 * d);
                target.normalize();
                pole.set(0, 0, 1).addScaledVector(target, -target.z).normalize();
                knee.copy(target)
                    .multiplyScalar(along)
                    .addScaledVector(pole, Math.sqrt(Math.max(0, l.a * l.a - along * along)));
                target.multiplyScalar(d).sub(knee);
                thighQ.setFromUnitVectors(l.top, knee.normalize()).multiply(l.topRest);
                calfQ.setFromUnitVectors(l.bottom, target.normalize()).multiply(l.bottomRest);
                l.thigh.parent!.getWorldQuaternion(parent).premultiply(inverse);
                l.thigh.quaternion.slerp(parent.invert().multiply(thighQ), mix);
                l.calf.quaternion.slerp(thighQ.invert().multiply(calfQ), mix);
                l.foot.quaternion.slerp(calfQ.invert().multiply(l.sole), mix);
            }
            actor.position.y = startY - (drop * mix) / unit;
        },
    };
}
