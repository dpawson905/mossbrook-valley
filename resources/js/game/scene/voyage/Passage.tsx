import { useFrame } from '@react-three/fiber';
import { useRef, type RefObject } from 'react';
import { Color, type DirectionalLight, type HemisphereLight, type PerspectiveCamera } from 'three';
import type { Player } from '../../api/types';
import { Beach } from './Beach';
import { Boat } from './Boat';
import { Sea } from './Sea';
import { Squall } from './Squall';
import { crossing, fade } from './timeline';

const amber = new Color('#ffdfaf'),
    overcast = new Color('#c8d5ff'),
    morning = new Color('#fff0ca');

function follow(camera: PerspectiveCamera, t: number) {
    const narrow = Math.min(1, Math.max(0, (1.38 - camera.aspect) / 0.95));
    let fov = 42;
    if (t < 7.25) {
        const k = fade(t, -2, 10);
        const distance = 19.64 - 5.15 * k + narrow * 5.5;
        const a = -2.47 + k * 0.78;
        camera.position.set(Math.sin(a) * distance, 5.8 - 2.7 * k, Math.cos(a) * distance);
        camera.lookAt(0, 3.86 - 0.31 * k, 1.26 - k);
    } else if (t < 13.28) {
        const k = fade(t, 5.5, 15.3);
        const y = 0.16 * Math.sin(t * 1.8);
        camera.position.set(3.46 + k * 0.58 + narrow, 3.54 + y * 0.48, 3.1 - k * 1.47 + narrow * 0.5);
        camera.lookAt(0.71, 2.31 + y, 1.06);
        fov = 36 + k * 7;
    } else if (t < 22.3) {
        const k = fade(t, 10, 22);
        camera.position.set(-10.9 + 5.1 * k - narrow * 4, 4.48 - k * 2.39, 10.11 + 0.53 * Math.sin(t * 0.73));
        camera.lookAt(-0.63, 3.34 - 0.21 * k, 0);
        fov = 48;
    } else {
        const k = fade(t, 22.5, 32);
        camera.position.set(-2.41 + 3.93 * k, 6.18 - 4.13 * k, -4.23 - 1.54 * k - narrow * 0.62);
        camera.lookAt(-0.49 + 0.25 * k, 0.47 + k * 0.64, -0.55 + k * 0.16);
        fov = 35 + 6 * k;
    }
    camera.fov = fov + 7 * narrow;
    camera.updateProjectionMatrix();
}

export function Passage({ playhead, player }: { playhead: RefObject<number>; player: Player }) {
    const sun = useRef<DirectionalLight>(null);
    const sky = useRef<HemisphereLight>(null);
    useFrame(({ camera }) => {
        const t = playhead.current;
        follow(camera as PerspectiveCamera, t);
        if (!sun.current || !sky.current) return;
        const { storm, land } = crossing(t);
        sun.current.color.copy(land ? morning : amber).lerp(overcast, storm);
        sun.current.position.set(land ? 5 : 7, land ? 8 : 5, land ? -1 : 3.8);
        sun.current.intensity = (land ? 2.14 : 2.44) - storm * 1.65;
        sky.current.intensity = (land ? 1.59 : 1.74) - storm * 1.07;
    }, -4);
    return (
        <>
            <hemisphereLight ref={sky} args={['#f3f6ff', '#ffe5bb', 1.76]} />
            <directionalLight
                ref={sun}
                castShadow
                position={[8, 8, 2]}
                shadow-mapSize-width={1024}
                shadow-mapSize-height={1024}
                shadow-normalBias={0.02}
                shadow-camera-top={8}
                shadow-camera-bottom={-8}
                shadow-camera-left={-8}
                shadow-camera-right={8}
            />
            <directionalLight position={[-5, 2, -6]} intensity={0.62} color="#e6f5ff" />
            <Sea playhead={playhead} />
            <Boat playhead={playhead} player={player} />
            <Beach playhead={playhead} player={player} />
            <Squall playhead={playhead} />
        </>
    );
}
