import { day } from '../../world/daylight';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, type Group, type PointLight, type ShaderMaterial, Vector3 } from 'three';
import type { FurnitureKind } from '../../api/types';
import { sceneMaterials, sceneTime } from '../materials';
import type { ModelGeometry } from '../geometry/sculpt';
import { Carving, pair, wood, TWO_PI } from './craft';

export function Painted({
    model,
    cast = true,
    ghost,
    outdoors,
}: {
    model: ModelGeometry;
    cast?: boolean;
    ghost?: boolean;
    outdoors?: boolean;
}) {
    const materials = sceneMaterials();
    const overlay = ghost === undefined ? null : ghost ? materials.ghostValid : materials.ghostBlocked;
    return (
        <group>
            {model.solid && (
                <mesh
                    geometry={model.solid}
                    material={overlay ?? (outdoors ? materials.world : materials.farmer)}
                    castShadow={cast && !overlay}
                    receiveShadow
                />
            )}
            {model.glow && <mesh geometry={model.glow} material={overlay ?? materials.glow} />}
            {model.glass && <mesh geometry={model.glass} material={overlay ?? materials.glass} />}
        </group>
    );
}

// The view outside follows the time of day. Keep the landscape inside the panes at any room angle.
const fragment = `
varying vec2 pane;
uniform float t;
uniform vec3 sky;
uniform vec3 haze;
uniform float night;
uniform float offset;
uniform vec3 disc;
uniform float stars;
void main(){
    vec2 p=pane;
    float x=p.x+offset;
    vec3 c=mix(haze,sky,smoothstep(.35,1.,p.y));
    vec2 grid=vec2(x,p.y)*vec2(18.,13.);
    float speck=fract(sin(dot(floor(grid),vec2(17.795,37.428))) * 4168.759);
    vec2 spark=fract(grid)-vec2(.15+.7*fract(speck*5.),.15+.7*fract(speck*9.));
    c+=stars*step(.74,speck)*(1.-smoothstep(.012,.078,length(spark)))*(.54+.16*sin(t*1.5+speck*132.));
    float d=length((p-disc.xy)*vec2(1.32,1.));
    float sun=disc.z*(1.-smoothstep(.054,.065,d));
    c+=vec3(.16,.14,.12)*disc.z*(1.-smoothstep(.063,.26,d));
    c=mix(c,mix(vec3(1.,.94,.65),vec3(.76,.83,1.),night),sun);
    float hill=.465+.075*cos(x*6.)+.047*sin(x*16.);
    vec3 ambient=mix(vec3(1.),vec3(.12,.19,.295),night);
    c=mix(c,vec3(.19,.58,.53)*ambient,1.-smoothstep(hill,hill+.012,p.y));
    float g=sin(x*27.+t*.76+sin(p.y*180.))+sin(p.y*88.);
    vec3 sea=mix(vec3(.085,.476,.538),vec3(.316,.84,.84),p.y*2.);
    if(g>1.535)sea+=vec3(.265,.25,.24);
    c=mix(c,sea*ambient,1.-smoothstep(.37,.376,p.y));
    for(int i=0;i<2;i++){
        float k=float(i);
        float f=.53-.24*k+.05*sin(k+x*19.+.7*sin(t*.66))+.039*cos(k+27.*x)+.038*sin(52.*x+t*.5);
        f*=pow(abs(p.x-.53)*1.94,1.75);
        f+=.132-.108*k;
        c=mix(c,mix(vec3(.31,.69,.14),vec3(.028,.309,.172),k)*ambient,1.-smoothstep(f,f+.012,p.y));
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
}
`;
export function OutsideView({ x, yaw }: { x: number; yaw: number }) {
    const pane = useRef<ShaderMaterial>(null);
    const uniforms = useMemo(
        () => ({
            sky: { value: new Color() },
            haze: { value: new Color() },
            t: sceneTime,
            night: { value: 0 },
            offset: { value: x + yaw },
            disc: { value: new Vector3() },
            stars: { value: 0 },
        }),
        [x, yaw],
    );
    useFrame(() => {
        if (!pane.current) return;
        const uniforms = pane.current.uniforms;
        uniforms.t.value = sceneTime.value;
        uniforms.sky.value.copy(day.skyTop);
        uniforms.haze.value.copy(day.fog);
        uniforms.night.value = day.night;
        uniforms.stars.value = day.night * Math.max(0, 1 - day.overcast * 1.5);
        // The two north windows share a quarter of the horizon.
        const dir = day.discDirection;
        const bearing = Math.atan2(dir.x, -dir.z) + yaw;
        const view = Math.atan2(Math.sin(bearing), Math.cos(bearing)) / (Math.PI / 2);
        const u = yaw === 0 ? view * 2 + (x < 0 ? 1 : 0) : view + 0.5;
        uniforms.disc.value.set(u, 0.56 + dir.y * 1.93, day.discVisibility);
    });
    return (
        <mesh position={[x, 1.923, 0.127]}>
            <planeGeometry args={[2.024, 1.57]} />
            <shaderMaterial
                ref={pane}
                uniforms={uniforms}
                vertexShader="varying vec2 pane; void main(){pane=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}"
                fragmentShader={fragment}
            />
        </mesh>
    );
}

export function LogFire() {
    const fire = useRef<Group>(null);
    const light = useRef<PointLight>(null);
    useFrame(() => {
        const t = sceneTime.value;
        if (light.current)
            light.current.intensity =
                (3.3 + day.glow * 2.4) * (0.955 + 0.06 * Math.sin(t * 8) + 0.022 * Math.sin(t * 15));
        fire.current?.children.forEach((obj, i) => {
            const a = t * (6 + i * 0.1) + i * 4.399,
                h = 0.245 + 0.151 * Math.cos(i * 1.701) + 0.082 * Math.cos(a) + 0.063 * Math.sin(a * 0.752);
            obj.scale.y = 0.157 + h * 0.91;
            obj.position.y = 0.447 + obj.scale.y * 0.448;
            obj.rotation.z = Math.sin(a * 0.669) * 0.205;
        });
    });
    return (
        <>
            <pointLight ref={light} position={[0, 0.708, 1.022]} color={0xff9536} distance={5.4} decay={1.66} />
            <group ref={fire}>
                {Array.from({ length: 8 }, (_, i) => (
                    <mesh
                        key={i}
                        position={[(i - 3.5) * 0.092, 0.641, 0.372 + (i % 3) * 0.048]}
                        scale={[0.125, 0.47, 0.105]}
                    >
                        <coneGeometry args={[1, 1, 8]} />
                        <meshBasicMaterial color={[0xff8425, 0xffd457, 0xffed92][i % 3]} toneMapped={false} />
                    </mesh>
                ))}
            </group>
        </>
    );
}

function Clockwork() {
    const minute = useRef<Group>(null),
        hour = useRef<Group>(null),
        pendulum = useRef<Group>(null);
    useFrame(() => {
        const local = day.hour;
        if (hour.current) hour.current.rotation.z = (-local * TWO_PI) / 12;
        if (minute.current) minute.current.rotation.z = -local * TWO_PI;
        if (pendulum.current) pendulum.current.rotation.z = 0.12 * Math.sin(sceneTime.value * Math.PI);
    });
    return (
        <>
            <group ref={hour} position={[0, 1.566, 0.358]}>
                <mesh position={[0, 0.06, 0]}>
                    <boxGeometry args={[0.028, 0.162, 0.013]} />
                    <meshStandardMaterial color={wood.ebony} />
                </mesh>
            </group>
            <group ref={minute} position={[0, 1.566, 0.378]}>
                <mesh position={[0, 0.093, 0]}>
                    <boxGeometry args={[0.02, 0.226, 0.013]} />
                    <meshStandardMaterial color={wood.heart} />
                </mesh>
            </group>
            <group ref={pendulum} position={[0, 1.176, 0.32]}>
                <mesh position={[0, -0.352, 0]}>
                    <boxGeometry args={[0.023, 0.704, 0.023]} />
                    <meshStandardMaterial color={wood.brass} />
                </mesh>
                <mesh position={[0, -0.688, 0]} scale={[0.107, 0.115, 0.047]}>
                    <sphereGeometry args={[1, 12, 9]} />
                    <meshStandardMaterial color={wood.brass} />
                </mesh>
            </group>
        </>
    );
}
function makeFish() {
    const m = new Carving(33);
    m.oval([0, 0, 0], [0.133, 0.078, 0.048], 0xe44112, { top: 0xffc425 });
    m.oval([-0.054, 0, 0], [0.025, 0.073, 0.048], 0xffedd0);
    for (const s of pair) {
        m.oval([-0.152, 0.034 * s, 0], [0.066, 0.038, 0.007], 0xff740a, { rot: [0, 0, -s * 0.54], top: 0xffc82a });
        m.oval([0.081, 0.01, s * 0.033], [0.014, 0.014, 0.008], 0x261b26);
    }
    return m.build();
}

function Shoal() {
    const model = useMemo(makeFish, []);
    const group = useRef<Group>(null);
    useFrame(() => {
        const t = sceneTime.value;
        group.current?.children.forEach((fish, i) => {
            const a = i * 3 + t * (0.661 - 0.17 * i);
            fish.position.set(
                0.483 * Math.sin(a),
                1.059 + i * 0.188 + 0.076 * Math.sin(0.88 * t + i),
                0.15 * Math.cos(a),
            );
            fish.rotation.y = Math.atan2(0.15 * Math.sin(a), 0.483 * Math.cos(a)) + Math.cos(9 * a) * 0.151;
        });
    });
    return (
        <group ref={group}>
            {pair.map((side) => (
                <group key={side}>
                    <Painted model={model} cast={false} />
                </group>
            ))}
        </group>
    );
}

function Steam() {
    const steam = useRef<Group>(null);
    useFrame(() => {
        const t = sceneTime.value;
        steam.current?.children.forEach((p, i) => {
            const a = (t * 0.62 + i / 4) % 1;
            p.position.set(Math.sin(t * 2 + a * 4) * a * 0.088, 0.913 + a * 0.26, 0.224);
            p.scale.setScalar((0.013 + a * 0.019) * (1 - a * a));
        });
    });
    return (
        <group ref={steam} position-x={0.36}>
            {Array.from({ length: 4 }, (_, i) => (
                <mesh key={i}>
                    <sphereGeometry args={[1, 6, 4]} />
                    <meshBasicMaterial color={0xfff4db} transparent opacity={0.31} depthWrite={false} />
                </mesh>
            ))}
        </group>
    );
}

export function Detail({ kind }: { kind: FurnitureKind }) {
    if (kind === 'aquarium') return <Shoal />;
    if (kind === 'clock') return <Clockwork />;
    if (kind === 'table') return <Steam />;
    return null;
}
