import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
    AnimationMixer,
    BufferAttribute,
    Color,
    Quaternion,
    Vector3,
    Mesh,
    MeshStandardMaterial,
    SkinnedMesh,
    type Group,
    type Object3D,
} from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { harvestSickle, wateringCan } from '../models/fieldGear';
import type { FieldGear, Gesture, Avatar, Look } from '../../api/types';
import { ISLANDER_HEIGHT } from '../../world/clearance';
import { colors, defaultFor } from '../../world/wardrobe';
import { islanderTexture } from './skin';
import { restingJoints, type RestPose } from './Resting';
import { footwork } from './footwork';

export type HandTool = FieldGear | 'axe' | 'shovel' | 'hammer' | 'hoe' | null;
const bodyUrl = '/kenney/Valley/islander.glb',
    stylesUrl = '/kenney/Valley/styles.glb';
const scale = ISLANDER_HEIGHT / 367;
export type Motion = 'idle' | 'walk' | 'run' | 'jump' | 'interactGround' | 'interactStanding' | 'fish' | 'climb';

interface Outfit {
    avatar: Avatar;
    look?: Look | null;
    bag?: boolean;
}

interface Person extends Outfit {
    motion?: () => Motion;
    stride?: () => { speed: number; side: number; turn: number };
    gesture?: () => { gesture: Gesture; start: number } | undefined;
    rodTip?: Vector3;
    tool?: () => HandTool;
    rest?: RestPose;
    hold?: (target: Object3D) => void;
}

function dress(body: Group, wardrobe: Group, { avatar, look: choice, bag }: Outfit) {
    const look = choice ?? defaultFor(avatar);
    const actor = clone(body);
    const map = islanderTexture(avatar, look);
    let restful: ReturnType<typeof islanderTexture> | undefined;
    const fabric = new MeshStandardMaterial({ map, roughness: 0.9 });
    const detail = new MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
    const accessories: Mesh[] = [];
    const skeletons = new Set<SkinnedMesh['skeleton']>();
    actor.traverse((node) => {
        if (node instanceof SkinnedMesh) {
            node.material = fabric;
            node.castShadow = true;
            node.receiveShadow = false;
            node.frustumCulled = false;
            skeletons.add(node.skeleton);
        }
    });
    const head = actor.getObjectByName('Head')!;
    const chest = actor.getObjectByName('UpperChest')!;
    const chestSample = chest.quaternion.clone();
    const hand = actor.getObjectByName('RightHand')!;
    const right = actor.getObjectByName('RightArm')!;
    const left = actor.getObjectByName('LeftArm')!;
    const hair = colors[look.tone];
    const axis = new Vector3(1, 0, 0);
    const across = new Vector3(0, 1, 0);
    const rotate = new Quaternion(),
        aim = new Quaternion(),
        from = new Quaternion();
    const forward = new Vector3(0, 0, 1),
        armPose = new Quaternion();
    const arms = [left, right].map((bone) => ({ bone, rest: bone.quaternion.clone() }));
    function wear(name: string, y: number, z: number, shades: string[], bone: Object3D = head, stretch = 1) {
        const shared = wardrobe.getObjectByName(name + 'Geo');
        if (!(shared instanceof Mesh)) return;
        const geo = shared.geometry.clone();
        const ids = geo.getAttribute('__region');
        const rgb = new Float32Array(ids.count * 3);
        const paint = shades.map((color) => new Color(color));
        for (let i = 0; i < ids.count; i++) (paint[ids.getX(i)] ?? paint[0]).toArray(rgb, i * 3);
        geo.deleteAttribute('__region');
        geo.setAttribute('color', new BufferAttribute(rgb, 3));
        const mesh = new Mesh(geo, detail);
        mesh.position.set(0, y, z);
        mesh.scale.setScalar(stretch);
        mesh.castShadow = true;
        accessories.push(mesh);
        bone.add(mesh);
        return mesh;
    }
    if (look.hair === 'cap') wear('cap', 0.65, 0.008, [avatar.hat, avatar.hat, '#fff5d2'], head, 1.1);
    if (look.hair === 'bob') wear('hairBobcut', 0.74, 0, [hair, new Color(hair).multiplyScalar(0.8).getStyle()]);
    if (look.hair === 'tail') wear('hairPonytail', 0.963, -0.355, [hair, avatar.hat]);
    if (look.hair === 'twins') wear('hairPigtail', 0.88, -0.32, [hair, avatar.hat]);
    if (look.hair === 'long') wear('hairTail', 0.81, -0.36, [hair, avatar.hat]);
    if (look.beard) wear('beard', 0.245, 0.264, [hair], head, 0.85);
    if (look.glasses !== 'none')
        wear(look.glasses === 'round' ? 'glassesRound' : 'glassesRetro', 0.45, 0.545, ['#302331', '#453f46']);
    const backpack = bag
        ? wear('modernBackpack', -0.26, -0.167, [avatar.coat, '#3d433d', '#b35e27', '#7e4228', '#f2b448'], chest, 0.91)
        : undefined;
    const feet = footwork(actor, scale);
    const joints = restingJoints(actor);
    const mixer = new AnimationMixer(actor);
    return {
        actor,
        mixer,
        hand,
        relax(rest?: RestPose) {
            const asleep = rest?.kind === 'hammock' && rest.weight > 0.89;
            if (asleep && !restful) restful = islanderTexture(avatar, look, true);
            fabric.map = asleep ? restful! : map;
            if (backpack) backpack.visible = !rest || rest.weight < 0.18;
            if (rest?.weight) joints.apply(rest);
        },
        fieldTool(name: FieldGear) {
            const mesh = new Mesh(name === 'sickle' ? harvestSickle() : wateringCan(), detail);
            mesh.scale.setScalar(1 / (100 * scale));
            mesh.castShadow = true;
            mesh.visible = false;
            mesh.position.set(0, 0.095, 0.05);
            accessories.push(mesh);
            hand.add(mesh);
            return mesh;
        },
        carry(prop: Object3D, can: boolean, work: number, swing: number) {
            // Spread the right arm just enough to keep the full can clear of the knees.
            right.parent!.getWorldQuaternion(from);
            actor.parent!.getWorldQuaternion(rotate);
            aim.copy(from).invert().multiply(rotate);
            const spread = can ? -0.34 : -0.19;
            const tilt = can ? -0.23 - work * 0.53 : -0.17;
            const arm = armPose.copy(aim).multiply(rotate.setFromAxisAngle(axis, tilt));
            arm.multiply(rotate.setFromAxisAngle(forward, spread)).multiply(aim.invert());
            right.quaternion.premultiply(arm);
            // The grip follows the fingers, but gravity keeps the can upright until the pour.
            hand.getWorldQuaternion(from);
            actor.parent!.getWorldQuaternion(rotate);
            prop.quaternion.copy(from).invert().multiply(rotate);
            prop.rotateY(can ? -0.18 : -0.58 + 0.93 * work);
            prop.rotateX(can ? 0.08 * swing + 0.96 * work : -0.27 + 0.48 * work + 0.12 * swing);
            if (!can) prop.rotateZ(0.38 + 0.7 * work);
        },
        pointArms(pitch: number) {
            for (const { bone } of arms) {
                from.copy(bone.parent!.quaternion);
                aim.setFromAxisAngle(axis, pitch);
                if (pitch > -2) aim.premultiply(rotate.setFromAxisAngle(across, bone === right ? 0.48 : -0.48));
                aim.multiply(from).premultiply(from.invert());
                bone.quaternion.premultiply(aim);
            }
        },
        gesture(kind: Gesture, seconds: number) {
            const t = Math.min(1, seconds / 1.62);
            const up = Math.min(1, t * 7, (1 - t) * 6);
            const cycle = Math.sin(t * Math.PI * 9);
            for (const { bone } of arms) {
                if (kind === 'wave' && bone === left) continue;
                const tilt = kind === 'wave' ? -2.64 + cycle * 0.18 : kind === 'heart' ? -1.31 : -1.58;
                const inward = kind === 'wave' ? -0.37 + 0.34 * cycle : kind === 'heart' ? 0.64 : 0.29 + 0.39 * cycle;
                from.copy(bone.parent!.quaternion);
                aim.setFromAxisAngle(axis, tilt * up);
                aim.premultiply(rotate.setFromAxisAngle(across, (bone === right ? 1 : -1) * inward * up));
                aim.multiply(from).premultiply(from.invert());
                bone.quaternion.premultiply(aim);
            }
        },
        step(dt: number, direction: number, turn: number) {
            joints.restore();
            chest.quaternion.copy(chestSample);
            feet.restore();
            for (const arm of arms) arm.bone.quaternion.copy(arm.rest);
            mixer.update(dt);
            chestSample.copy(chest.quaternion);
            // Let the shoulders lead the hips through a reversal. Never alter the input heading.
            if (Math.abs(turn) > 0.04) {
                chest.parent!.getWorldQuaternion(from);
                rotate.setFromAxisAngle(across, Math.tanh(turn * 0.92) * 0.31);
                aim.copy(from).invert().multiply(rotate).multiply(from);
                chest.quaternion.premultiply(aim);
            }
            for (const arm of arms) arm.rest.copy(arm.bone.quaternion);
            feet.step(dt, direction);
        },
        dispose() {
            mixer.stopAllAction();
            mixer.uncacheRoot(actor);
            for (const prop of accessories) prop.geometry.dispose();
            for (const rig of skeletons) rig.dispose();
            fabric.dispose();
            map.dispose();
            restful?.dispose();
            detail.dispose();
        },
    };
}

export function Islander({ avatar, look, bag = false, motion, stride, gesture, rodTip, tool, hold, rest }: Person) {
    const { scene: body, animations } = useGLTF(bodyUrl);
    const supplies = useGLTF('/kenney/Valley/island-life.glb');
    const styles = useGLTF(stylesUrl);
    const { skin, coat, hat } = avatar;
    const face = look?.face,
        hair = look?.hair,
        tone = look?.tone,
        outfit = look?.outfit,
        glasses = look?.glasses,
        beard = look?.beard;
    const rig = useMemo(() => {
        const chosen =
            face && hair && tone && outfit && glasses ? { face, hair, tone, outfit, glasses, beard: !!beard } : null;
        const person = dress(body, styles.scene, { avatar: { skin, coat, hat }, look: chosen, bag });
        const actions = new Map(animations.map((clip) => [clip.name, person.mixer.clipAction(clip)]));
        const current = actions.get('idle')!.play();
        person.mixer.update(0);
        const tools = new Map<HandTool, Object3D>();
        if (tool) {
            for (const name of ['sickle', 'wide_can'] as const) tools.set(name, person.fieldTool(name));
            for (const name of ['axe', 'shovel', 'hammer', 'hoe'] as const) {
                const prop = supplies.scene.getObjectByName('tool-' + name)!.clone();
                prop.scale.setScalar(5.1);
                prop.rotation.set(0, 0, Math.PI / 2);
                prop.position.set(0.38, 0.16, 0);
                prop.visible = false;
                tools.set(name, prop);
                person.hand.add(prop);
            }
        }
        return { ...person, tools, actions, current };
    }, [
        body,
        supplies.scene,
        styles.scene,
        animations,
        skin,
        coat,
        hat,
        face,
        hair,
        tone,
        outfit,
        glasses,
        beard,
        bag,
    ]);

    useEffect(() => () => rig.dispose(), [rig]);
    useFrame((_, dt) => {
        const mode = motion?.() ?? 'idle';
        const clip = mode === 'fish' ? 'idle' : mode === 'climb' ? 'walk' : mode;
        const action = rig.actions.get(clip)!;
        if (action !== rig.current) {
            rig.current.fadeOut(0.14);
            action.reset().fadeIn(0.14).play();
            rig.current = action;
        }
        const speed =
            mode === 'interactGround'
                ? 3.5
                : mode === 'interactStanding'
                  ? 2.4
                  : mode === 'run'
                    ? 1.2
                    : mode === 'walk'
                      ? 1.34
                      : 0.84;
        const gait = mode === 'walk' || mode === 'run' ? stride?.() : undefined;
        // Keep fades on their own clock even when a very light tilt slows the feet.
        if (gait) {
            const cadence =
                mode === 'run'
                    ? Math.min(1.53, gait.speed * 0.287)
                    : Math.min(gait.speed * 1.24, 0.72 + gait.speed * 0.34, 1.64);
            action.timeScale = Math.max(0.14, cadence) / speed;
        } else action.timeScale = 1;
        rig.step(Math.min(0.08, dt) * speed, gait?.side ?? 0, gait?.turn ?? 0);
        rig.relax(rest);
        const greeting = rest?.weight ? undefined : gesture?.();
        const active = rest?.weight || greeting || mode === 'climb' || mode === 'fish' ? null : tool?.();
        for (const [name, prop] of rig.tools) prop.visible = active === name;
        if (active === 'sickle' || active === 'wide_can') {
            const t = action.time / action.getClip().duration;
            const work = mode === 'interactGround' || mode === 'interactStanding' ? Math.sin(t * Math.PI) : 0;
            rig.carry(rig.tools.get(active)!, active === 'wide_can', work, gait ? Math.sin(2 * Math.PI * t) : 0);
        }
        hold?.(rig.hand);
        if (greeting) rig.gesture(greeting.gesture, (performance.now() - greeting.start) / 1000);
        else if (mode === 'fish' || mode === 'climb') {
            const pitch = mode === 'fish' ? -1.25 : -2.24;
            rig.pointArms(pitch);
            if (rodTip) rig.hand.localToWorld(rodTip.set(0, 0.12, 0));
        }
    }, -2.9);
    return (
        <group scale={scale}>
            <primitive object={rig.actor} dispose={null} />
        </group>
    );
}
