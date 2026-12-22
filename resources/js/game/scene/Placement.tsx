import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
    BufferAttribute,
    BufferGeometry,
    DataTexture,
    NearestFilter,
    RedFormat,
    ShaderMaterial,
    UnsignedByteType,
    type Group,
    type Mesh,
} from 'three';

import { bedObstacle, drawingBed, NORTH, SOUTH, EAST, WEST } from '../world/beds';
import { Batch, type Placement as Pose } from './Batch';
import { objectModel } from './models/library';
import type { Snapshot } from '../api/types';
import { carryPreview, type PlacementGrip } from '../state/actions';
import { occupancyOf } from '../state/runtime';
import { getState, useGame } from '../state/store';
import { tileIndex } from '../world/grid';
import type { Terrain } from '../world/terrain';
import { ghostParts } from './ghost';
import { sceneMaterials, sceneTime } from './materials';
import { fitOutline, Outline, useOutlineMaterial } from './Outline';

const OPEN = 0;
const RESERVED = 85;
const TAKEN = 170;

const GRID_VERTEX = /* glsl */ `
    varying vec2 vWorld;
    void main() {
        vWorld = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const GRID_FRAGMENT = /* glsl */ `
    uniform sampler2D uTiles;
    uniform vec2 uSize;
    uniform vec2 uTarget;
    uniform float uShow;
    uniform float uTime;
    varying vec2 vWorld;

    void main() {
        vec2 tile = floor(vWorld);
        if (tile.x < 0.0 || tile.y < 0.0 || tile.x >= uSize.x || tile.y >= uSize.y) {
            discard;
        }
        float kind = texture2D(uTiles, (tile + 0.5) / uSize).r;
        vec2 local = fract(vWorld);
        vec2 edge = min(local, 1.0 - local);
        float line = 1.0 - smoothstep(0.012, 0.035, min(edge.x, edge.y));
        // Grid lines only appear around the piece being placed; the rest of the plot stays clean.
        float near = 1.0 - smoothstep(2.5, 6.0, distance(vWorld, uTarget));

        vec3 color = vec3(1.0, 0.97, 0.85);
        float alpha = line * 0.42 * near;
        if (kind < 0.2) {
            // Free ground: a small pale dot on every open tile, gently pulsing outward from the target.
            float dotMask = 1.0 - smoothstep(0.06, 0.1, distance(local, vec2(0.5)));
            float pulse = 0.75 + 0.25 * sin(uTime * 2.0 - distance(vWorld, uTarget) * 0.6);
            alpha += dotMask * (0.24 + 0.3 * near) * pulse;
        } else if (kind < 0.5) {
            // Reserved lanes: a soft rose hatch inset from the tile edge.
            float hatch = smoothstep(0.35, 0.5, abs(fract((vWorld.x + vWorld.y) * 2.5) - 0.5) * 2.0);
            float inset = smoothstep(0.03, 0.09, min(edge.x, edge.y));
            color = vec3(1.0, 0.56, 0.5);
            alpha = inset * (0.1 + hatch * 0.2) + line * 0.12 * near;
        } else {
            color = vec3(0.36, 0.31, 0.5);
            alpha = 0.04 + line * 0.1 * near;
        }
        gl_FragColor = vec4(color, alpha * uShow);
    }
`;

function buildDrape(terrain: Terrain): BufferGeometry {
    const perTile = 2;
    const columns = terrain.width * perTile + 1;
    const rows = terrain.depth * perTile + 1;
    const positions = new Float32Array(columns * rows * 3);
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++) {
            const x = i / perTile;
            const z = j / perTile;
            positions.set([x, Math.max(terrain.groundHeight(x, z), -0.12) + 0.045, z], (j * columns + i) * 3);
        }
    }
    const indices: number[] = [];
    for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < columns - 1; i++) {
            const a = j * columns + i;
            indices.push(a, a + columns, a + 1, a + 1, a + columns, a + columns + 1);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    return geometry;
}

interface PlacementProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

/**
 * Build-mode visuals: a tinted ghost of the chosen model or of the planting being transplanted, its
 * footprint, and a plot-wide overlay that marks reserved lanes and dots every tile that is free.
 */
export function Placement({ snapshot, terrain }: PlacementProps) {
    const build = useGame((state) => state.build);
    const preview = useGame((state) => state.preview);
    const materials = sceneMaterials();
    const drape = useMemo(() => buildDrape(terrain), [terrain]);
    const tiles = useMemo(() => {
        const texture = new DataTexture(
            new Uint8Array(terrain.width * terrain.depth),
            terrain.width,
            terrain.depth,
            RedFormat,
            UnsignedByteType,
        );
        texture.magFilter = NearestFilter;
        texture.minFilter = NearestFilter;
        return texture;
    }, [terrain]);
    const gridMaterial = useMemo(
        () =>
            new ShaderMaterial({
                vertexShader: GRID_VERTEX,
                fragmentShader: GRID_FRAGMENT,
                transparent: true,
                depthWrite: false,
                uniforms: {
                    uTiles: { value: tiles },
                    uSize: { value: [terrain.width, terrain.depth] },
                    uTarget: { value: [terrain.width / 2, terrain.depth / 2] },
                    uShow: { value: 0 },
                    uTime: sceneTime,
                },
            }),
        [tiles, terrain],
    );
    useEffect(() => () => drape.dispose(), [drape]);
    useEffect(() => () => tiles.dispose(), [tiles]);
    useEffect(() => () => gridMaterial.dispose(), [gridMaterial]);

    // Classify every tile exactly as the server will, lifting the piece being moved off the board.
    const garden = drawingBed(build);
    const movingId = build?.mode === 'move' ? build.objectId : null;
    useEffect(() => {
        const occupancy = occupancyOf(snapshot);
        const data = tiles.image.data as Uint8Array;
        for (let z = 0; z < occupancy.depth; z++) {
            for (let x = 0; x < occupancy.width; x++) {
                const index = tileIndex(occupancy, x, z);
                if (garden) {
                    data[index] = bedObstacle(snapshot, occupancy, x, z) ? RESERVED : OPEN;
                    continue;
                }
                const object = occupancy.objects[index];
                const taken = (object && object.id !== movingId) || occupancy.crops[index] || occupancy.animals[index];
                data[index] = occupancy.reserved[index] ? RESERVED : taken ? TAKEN : OPEN;
            }
        }
        tiles.needsUpdate = true;
    }, [snapshot, tiles, movingId, garden]);

    const grip = useRef<PlacementGrip | null>(null);
    const grid = useRef<Mesh>(null);
    const ghost = useRef<Group>(null);
    const footprint = useRef<Mesh>(null);
    const validOutline = useOutlineMaterial(0x8be27c, 0.3);
    const blockedOutline = useOutlineMaterial(0xff8672, 0.3);
    const active = build !== null;
    // Growth moves over days, so the look is read once per snapshot rather than on a clock.
    const parts = useMemo(
        () => (build ? ghostParts(snapshot, build, (Date.now() + getState().clockOffset) / 1000) : []),
        [snapshot, build],
    );
    const planter = useMemo(() => {
        if (!garden || !preview) return [];
        const tiles = new Map<number, Pose[]>();
        const { x, z, width, depth } = preview;
        const end = x + width,
            bottom = z + depth;
        for (let r = Math.max(0, z); r < Math.min(bottom, terrain.depth); r++)
            for (let c = Math.max(0, x); c < Math.min(end, terrain.width); c++) {
                const mask =
                    (c > x ? WEST : 0) | (c + 1 < end ? EAST : 0) | (r > z ? NORTH : 0) | (r + 1 < bottom ? SOUTH : 0);
                const list = tiles.get(mask) ?? [];
                list.push({ x: c + 0.5, z: r + 0.5, y: terrain.groundHeight(c + 0.5, r + 0.5) + 0.054 });
                tiles.set(mask, list);
            }
        return [...tiles.entries()];
    }, [garden, preview, terrain]);
    const ghostMaterial = preview?.valid ? materials.ghostValid : materials.ghostBlocked;

    const centreX = preview ? preview.x + preview.width / 2 : 0;
    const centreZ = preview ? preview.z + preview.depth / 2 : 0;
    const ground = preview ? terrain.groundHeight(centreX, centreZ) : 0;
    const outline = preview?.valid ? validOutline : blockedOutline;

    useEffect(() => {
        if (footprint.current && preview) {
            fitOutline(footprint.current, outline, preview.x, ground + 0.07, preview.z, preview.width, preview.depth);
        }
    }, [preview, outline, ground]);

    useFrame((_, delta) => {
        grip.current = active ? carryPreview(grip.current) : null;
        const { uniforms } = gridMaterial;
        uniforms.uShow.value += ((active ? 1 : 0) - uniforms.uShow.value) * Math.min(1, delta * 6);
        if (grid.current) {
            grid.current.visible = uniforms.uShow.value > 0.01;
        }
        if (preview) {
            const target = uniforms.uTarget.value as number[];
            target[0] += (centreX - target[0]) * Math.min(1, delta * 12);
            target[1] += (centreZ - target[1]) * Math.min(1, delta * 12);
        }
        if (ghost.current) {
            ghost.current.position.y = ground + 0.06 + Math.sin(sceneTime.value * 3) * 0.025;
        }
    });

    return (
        <>
            <mesh ref={grid} geometry={drape} material={gridMaterial} visible={false} renderOrder={7} />
            {planter.map(([mask, items]) => (
                <Batch
                    key={mask}
                    geometry={objectModel('bed', mask).solid}
                    items={items}
                    material={ghostMaterial}
                    renderOrder={9}
                />
            ))}
            {build && preview && !garden && (
                <>
                    <group ref={ghost} position={[centreX, ground + 0.06, centreZ]}>
                        {parts.map((each) => (
                            <mesh
                                key={each.geometry.uuid}
                                geometry={each.geometry}
                                material={ghostMaterial}
                                position-y={each.lift}
                                rotation-y={each.turn}
                                scale={each.scale}
                                renderOrder={9}
                            />
                        ))}
                    </group>
                    <Outline ref={footprint} material={outline} />
                </>
            )}
        </>
    );
}
