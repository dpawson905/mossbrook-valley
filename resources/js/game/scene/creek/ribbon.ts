import { BufferAttribute, BufferGeometry } from 'three';

import { smoothstep } from '../../world/random';
import { mainShare } from './backwater';
import { columnOffset, ROW_STEP } from './channel';
import type { Creek } from './creek';

/**
 * How far the bed overlay rides above the island mesh it dresses. That mesh is coarser and cuts
 * the corner of the bank's curve by up to a few hundredths, so the overlay must clear it.
 */
export const BED_LIFT = 0.045;

export interface CreekRibbons {
    surface: BufferGeometry;
    bed: BufferGeometry;
    dispose(): void;
}

/**
 * Two meshes over the channel grid: the water surface and, beneath it, the bed that carries the
 * stones and caustics. Each vertex knows its stream coordinates and the depth of water over it, so
 * the shore is wherever the terrain says it is, with no gaps on the bends.
 */
export function buildRibbons(creek: Creek): CreekRibbons {
    const { channel, flow } = creek;
    const { rows, columns } = channel;
    const count = rows * columns;
    const surface = new Float32Array(count * 3);
    const bed = new Float32Array(count * 3);
    const stream = new Float32Array(count * 2);
    const flowUv = new Float32Array(count * 2);
    const heading = new Float32Array(count * 2);

    for (let row = 0; row < rows; row++) {
        const s = row * ROW_STEP;
        for (let col = 0; col < columns; col++) {
            const index = row * columns + col;
            const n = columnOffset(col);
            const offset = n * channel.pinch[row];
            const x = channel.x[row] + channel.normalX[row] * offset;
            const z = channel.z[row] + channel.normalZ[row] * offset;
            surface.set([x, channel.level[row], z], index * 3);
            bed.set([x, channel.level[row] - channel.depth[index] + BED_LIFT, z], index * 3);
            stream.set([s, n], index * 2);
            flowUv.set(flow.uv(s, n), index * 2);
            heading.set([channel.normalZ[row], -channel.normalX[row]], index * 2);
        }
    }

    const indices = new Uint32Array((rows - 1) * (columns - 1) * 6);
    let cursor = 0;
    for (let row = 0; row < rows - 1; row++) {
        for (let col = 0; col < columns - 1; col++) {
            const a = row * columns + col;
            const b = a + 1;
            const c = a + columns;
            indices.set([a, b, c, b, c + 1, c], cursor);
            cursor += 6;
        }
    }

    // The bed runs on under a branch's mouth, where the branch lays its own over the same stones; the
    // surface hands over to the branch's there, each drawing its share and no more.
    const bedFade = new Float32Array(count);
    const fade = new Float32Array(count);
    for (let index = 0; index < count; index++) {
        const coast = channel.terrain.coast(surface[index * 3], surface[index * 3 + 2]);
        const outer = smoothstep(0.95, 1.28, Math.abs(stream[index * 2 + 1]));
        const x = surface[index * 3];
        const end = channel.terrain.oceanZ === null ? coast : Math.min(x, channel.terrain.width - x) + 0.64;
        bedFade[index] = smoothstep(-1.45, 0.23, end) * (1 - outer * smoothstep(1.29, 0.41, coast));
        fade[index] = bedFade[index] * mainShare(channel.terrain, x, surface[index * 3 + 2]);
    }
    const shared = {
        index: new BufferAttribute(indices, 1),
        stream: new BufferAttribute(stream, 2),
        flowUv: new BufferAttribute(flowUv, 2),
        waterDepth: new BufferAttribute(channel.depth, 1),
    };
    const assemble = (positions: Float32Array, fading: Float32Array): BufferGeometry => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('stream', shared.stream);
        geometry.setAttribute('flowUv', shared.flowUv);
        geometry.setAttribute('waterDepth', shared.waterDepth);
        geometry.setAttribute('fade', new BufferAttribute(fading, 1));
        geometry.setIndex(shared.index);
        geometry.computeBoundingSphere();
        return geometry;
    };

    const surfaceGeometry = assemble(surface, fade);
    surfaceGeometry.setAttribute('heading', new BufferAttribute(heading, 2));
    const bedGeometry = assemble(bed, bedFade);
    bedGeometry.computeVertexNormals();

    return {
        surface: surfaceGeometry,
        bed: bedGeometry,
        dispose() {
            surfaceGeometry.dispose();
            bedGeometry.dispose();
        },
    };
}
