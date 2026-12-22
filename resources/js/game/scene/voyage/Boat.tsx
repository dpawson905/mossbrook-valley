import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Color, Mesh, MeshStandardMaterial, type Group } from 'three';
import type { Player } from '../../api/types';
import { Islander } from '../people/Islander';
import { Kit, useKit } from './Kits';
import { finishMaterial } from '../surface';
import { crossing } from './timeline';

function cloth() {
    const canvas = new MeshStandardMaterial({ vertexColors: true, roughness: 0.87 });
    const time = { value: 0 },
        wind = { value: 0 };
    canvas.onBeforeCompile = (shader) => {
        shader.uniforms.uSail = time;
        shader.uniforms.uWind = wind;
        shader.vertexShader =
            'uniform float uSail; uniform float uWind;\n' +
            shader.vertexShader.replace(
                '#include <begin_vertex>',
                `
            #include <begin_vertex>
            float slack=(1.-smoothstep(5.,7.81,position.y))*smoothstep(3.17,5.06,position.y);
            float roll=sin(uSail*3.4+position.x*2.4+position.y*.92)*.1+sin(position.x*4.+uSail*4.)*.04;
            transformed.z+=slack*(roll*(.6+uWind)+.17);
        `,
            );
    };
    return { canvas: finishMaterial(canvas, 'canvas'), time, wind };
}

export function Boat({ playhead, player }: { playhead: RefObject<number>; player: Player }) {
    const boat = useRef<Group>(null);
    const boatman = useRef<Group>(null);
    const source = useKit('ship-small');
    const sails = useMemo(() => {
        const fabric = cloth();
        const flag = new MeshStandardMaterial({ color: new Color('#cc3f2a'), roughness: 0.96 });
        const first = source.getObjectByName('flag-a')!;
        const second = source.getObjectByName('flag-b')!;
        const sail = source.getObjectByName('sail-a')!;
        for (const piece of [first, second, sail]) {
            if (piece instanceof Mesh) piece.material = piece === sail ? fabric.canvas : flag;
        }
        return { ...fabric, flag, first, second };
    }, [source]);
    useEffect(
        () => () => {
            sails.canvas.dispose();
            sails.flag.dispose();
        },
        [sails],
    );

    useFrame(() => {
        if (!boat.current || !boatman.current) return;
        const t = playhead.current;
        const { land, storm, wall } = crossing(t);
        boat.current.visible = !land;
        if (land) return;
        sails.time.value = t;
        sails.wind.value = storm;
        const flap = 0.18 * Math.sin(t * 4) + 0.12 * Math.cos(t * 5.8);
        sails.first.rotation.y = flap;
        sails.second.rotation.y = flap * 0.87;
        const sway = 0.041 + storm * 0.119;
        boat.current.position.y = -1.15 + (0.19 + 0.43 * storm) * Math.sin(t * 1.8) + 0.5 * wall;
        boat.current.rotation.set(
            0.037 + Math.sin(t * 1.85 - 1.2) * sway + 0.26 * wall,
            0.045 * Math.sin(t * 0.5),
            Math.sin(t * 2.19) * sway * 1.1 - 0.63 * wall,
        );
        boatman.current.rotation.z = -boat.current.rotation.z * 0.64;
        boatman.current.rotation.x = -boat.current.rotation.x * 0.67 + storm * 0.21;
        boatman.current.rotation.y = 0.52 + 0.41 * Math.sin(t * 0.91);
    }, -2);
    return (
        <group ref={boat}>
            <primitive object={source} dispose={null} />
            <group position={[0.78, 2.1, 1.16]} ref={boatman}>
                <group scale={1.19}>
                    <Islander avatar={player.avatar} look={player.look} />
                </group>
            </group>
            <Kit name="crate" position={[-1.13, 2.1, 0.48]} scale={0.83} turn={0.09} />
            <Kit name="barrel" position={[1.37, 2.1, -1.17]} scale={0.71} />
            <Kit name="bedroll-packed" position={[-1.13, 2.92, 0.44]} scale={2.56} />
            <Kit name="bottle" position={[1.35, 2.997, -1.11]} scale={1.65} />
            <mesh position={[0.4, 4.075, -2.9]}>
                <sphereGeometry args={[0.135, 10, 8]} />
                <meshBasicMaterial color="#ffdf7a" />
            </mesh>
            <pointLight position={[0.68, 4.3, -2.38]} color="#ffb75b" intensity={2.3} distance={5} />
        </group>
    );
}
