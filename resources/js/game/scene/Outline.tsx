import { useEffect, useMemo, type Ref } from 'react';
import { Color, PlaneGeometry, ShaderMaterial, type Mesh } from 'three';

const VERTEX = /* glsl */ `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const FRAGMENT = /* glsl */ `
    uniform vec3 uColor;
    uniform vec2 uSize;
    uniform float uFill;
    varying vec2 vUv;

    void main() {
        // A rounded rectangle in tile units: soft fill with a brighter rim.
        vec2 p = (vUv - 0.5) * uSize;
        vec2 q = abs(p) - (uSize * 0.5 - 0.16);
        float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.12;
        float inside = 1.0 - smoothstep(-0.01, 0.01, sdf);
        float rim = inside * smoothstep(-0.085, -0.055, sdf);
        gl_FragColor = vec4(uColor, inside * uFill + rim * 0.75);
    }
`;

const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export function createOutlineMaterial(color: number, fill: number): ShaderMaterial {
    return new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: { uColor: { value: new Color(color) }, uSize: { value: [1, 1] }, uFill: { value: fill } },
    });
}

/** Sizes an outline mesh to a footprint; safe to call every frame. */
export function fitOutline(
    mesh: Mesh,
    material: ShaderMaterial,
    x: number,
    y: number,
    z: number,
    width: number,
    depth: number,
): void {
    mesh.position.set(x + width / 2, y, z + depth / 2);
    mesh.scale.set(width, 1, depth);
    const size = material.uniforms.uSize.value as number[];
    size[0] = width;
    size[1] = depth;
}

interface OutlineProps {
    ref?: Ref<Mesh>;
    material: ShaderMaterial;
    visible?: boolean;
}

/** A soft rounded footprint drawn on the ground, used for hover, selection and placement. */
export function Outline({ ref, material, visible = true }: OutlineProps) {
    return <mesh ref={ref} geometry={plane} material={material} visible={visible} renderOrder={8} />;
}

export function useOutlineMaterial(color: number, fill: number): ShaderMaterial {
    const material = useMemo(() => createOutlineMaterial(color, fill), [color, fill]);
    useEffect(() => () => material.dispose(), [material]);
    return material;
}
