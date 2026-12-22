import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { Object3D, type Group, type InstancedMesh, type MeshBasicMaterial } from 'three';
import { seeded } from '../../world/random';
import { crossing } from './timeline';

export function Squall({ playhead }: { playhead: RefObject<number> }) {
    const rain = useRef<InstancedMesh>(null);
    const shower = useRef<MeshBasicMaterial>(null);
    const spray = useRef<InstancedMesh>(null);
    const birds = useRef<Group>(null);
    const { grains, particle } = useMemo(() => {
        const rand = seeded(731);
        return {
            grains: Array.from({ length: 720 }, () => ({ x: rand() - 0.5, h: rand(), z: rand() - 0.5, s: rand() })),
            particle: new Object3D(),
        };
    }, []);
    useFrame(() => {
        if (!rain.current || !spray.current || !shower.current || !birds.current) return;
        const t = playhead.current;
        const { land, storm, wall } = crossing(t);
        rain.current.visible = storm > 0.04;
        spray.current.visible = !land;
        birds.current.visible = storm < 0.52;
        if (birds.current.visible) {
            const v = land ? t - 22 : t;
            birds.current.position.set(6 - v * 1.32, 6.88 + 0.59 * Math.sin(v), 12 + v * 0.38);
            for (let i = 0; i < birds.current.children.length; i++) {
                const gull = birds.current.children[i];
                gull.children[0].rotation.z = 0.2 + 0.55 * Math.sin(t * 5.7 + i * 2);
                gull.children[1].rotation.z = -gull.children[0].rotation.z;
            }
        }
        if (land) return;
        if (rain.current.visible) {
            shower.current.opacity = storm * 0.36;
            for (let i = 0; i < grains.length; i++) {
                const { x, h, z, s } = grains[i];
                const drop = (t * (1 + s * 0.3) + h) % 1;
                particle.position.set(x * 24 - (drop - 0.5) * 6, 12 - drop * 14, z * 26);
                particle.rotation.set(0.11, 0, -0.4);
                particle.scale.set(0.011, s * 0.28 + 0.26, 0.011);
                particle.updateMatrix();
                rain.current.setMatrixAt(i, particle.matrix);
            }
            rain.current.instanceMatrix.needsUpdate = true;
        }
        for (let i = 0; i < 106; i++) {
            const { x, h, z, s } = grains[i];
            const life = (t * (0.91 + s * 0.56) + h) % 1;
            const lift = 4 * life * (1 - life);
            const side = i % 2 === 0 ? -1 : 1;
            const low = t > 6.8 && t < 13.3 ? 0.21 : 1;
            particle.position.set(
                side * (0.92 + life * 2.2) + x * 0.68,
                0.04 + low * (0.5 + storm * 1.34 + wall * 2) * lift * (0.41 + s * 0.86),
                2.26 + z * 1.12 - 5.23 * life + wall * 1.4,
            );
            particle.rotation.set(0, 0, 0);
            particle.scale.setScalar((0.012 + s * 0.047) * lift * (1 + storm * 1.5));
            particle.updateMatrix();
            spray.current.setMatrixAt(i, particle.matrix);
        }
        spray.current.instanceMatrix.needsUpdate = true;
    });
    return (
        <>
            <instancedMesh args={[undefined, undefined, grains.length]} ref={rain} frustumCulled={false}>
                <boxGeometry />
                <meshBasicMaterial ref={shower} color="#e0f3ff" transparent depthWrite={false} />
            </instancedMesh>
            <instancedMesh args={[undefined, undefined, 106]} ref={spray} frustumCulled={false}>
                <icosahedronGeometry args={[1, 0]} />
                <meshBasicMaterial color="#edffff" transparent opacity={0.72} depthWrite={false} />
            </instancedMesh>
            <group ref={birds}>
                {[0, 1, 2].map((i) => (
                    <group key={i} position={[i * 1.5, -0.45 * i, i * 1.35]}>
                        {[-1, 1].map((s) => (
                            <group key={s}>
                                <mesh
                                    position={[-s * 0.27, 0.06, 0]}
                                    rotation-z={-s * 0.22}
                                    scale={[0.29, 0.049, 0.094]}
                                >
                                    <sphereGeometry args={[1, 6, 5]} />
                                    <meshStandardMaterial color="#fff7ea" />
                                </mesh>
                                <mesh position={[-s * 0.66, 0.07, 0]} rotation-z={s * 0.24} scale={[0.21, 0.031, 0.06]}>
                                    <sphereGeometry args={[1, 6, 5]} />
                                    <meshStandardMaterial color="#55455b" />
                                </mesh>
                            </group>
                        ))}
                    </group>
                ))}
            </group>
        </>
    );
}
