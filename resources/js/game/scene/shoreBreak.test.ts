import { Vector3 } from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { countrysideSnapshot } from '../testing/starter';
import { BOULDER_RADIUS, shoreRocks } from '../world/coast';
import { buildOccupancy, inPlot, tileIndex } from '../world/grid';
import { createTerrain, WATER_LEVEL } from '../world/terrain';
import { seaRock } from './models/seaRock';
import { coveredStones, outcrops, waveContact } from './shoreBreak';

const save = countrysideSnapshot();
const terrain = createTerrain({ ...save.world, layout: 'valley' });

describe('tidal rocks', () => {
    it('keeps each ledge inside the casting clearance, including its satellite stones', () => {
        for (let i = 0; i < 6; i++) {
            const geo = seaRock(i);
            const pos = geo.getAttribute('position');
            const normal = geo.getAttribute('normal');
            let radius = 0;
            let normalError = 0;
            for (let j = 0; j < pos.count; j++) {
                radius = Math.max(radius, Math.hypot(pos.getX(j), pos.getZ(j)));
                normalError = Math.max(
                    normalError,
                    Math.abs(1 - new Vector3().fromBufferAttribute(normal, j).length()),
                );
            }
            expect(normalError).toBeLessThan(1e-5);
            const clearance = BOULDER_RADIUS[i % 3];
            expect(radius).toBeLessThanOrEqual(clearance);
            expect(radius).toBeGreaterThan(clearance * 0.96);
        }
    });

    it('moves the foam around a rotated stack with its actual waterline', () => {
        const rock = { x: 24, z: 32, y: WATER_LEVEL - 0.23, scale: 2.42, turn: 1.07, stretch: 1.14 };
        const { texture, uv } = waveContact(terrain, [[rock]]);
        const { width, height, data } = texture.image;
        if (!data) throw new Error('The wave mask has no pixel data.');
        const mask = new Uint8Array(data.buffer);
        const sample = (p: Vector3) => {
            const col = Math.floor((p.x + uv.z) * uv.x * width);
            const row = Math.floor((p.z + uv.z) * uv.y * height);
            return mask[row * width + col];
        };
        // Transform the mesh with Three.js and intersect it with a horizontal plane in world space.
        const mesh = seaRock(0).clone();
        mesh.scale(rock.scale, rock.scale * rock.stretch, rock.scale);
        mesh.rotateY(rock.turn);
        mesh.translate(rock.x, rock.y, rock.z);
        const attr = mesh.getAttribute('position');
        const samples: number[] = [];
        for (let i = 0; i < attr.count; i += 3) {
            for (let j = 0; j < 3; j++) {
                const a = new Vector3().fromBufferAttribute(attr, i + j);
                const b = new Vector3().fromBufferAttribute(attr, i + ((j + 1) % 3));
                if (a.y > WATER_LEVEL === b.y > WATER_LEVEL) continue;
                samples.push(sample(a.lerp(b, (WATER_LEVEL - a.y) / (b.y - a.y))));
            }
        }
        expect(samples.length).toBeGreaterThan(32);
        expect(Math.min(...samples)).toBeGreaterThan(211);
        expect(sample(new Vector3(rock.x + 3, WATER_LEVEL, rock.z))).toBe(0);
        mesh.dispose();
        texture.dispose();
    });

    it('removes covered shore decorations while leaving offshore stacks in place', () => {
        const grid = buildOccupancy(save);
        const rocks = shoreRocks(terrain);
        const visible = coveredStones(terrain, grid);
        const spot = rocks.find(({ x, z }, i) => inPlot(grid, x, z) && visible[i] === '0')!;
        const surface = tileIndex(grid, Math.floor(spot.x), Math.floor(spot.z));
        grid.stall[surface] = 1;
        const hidden = coveredStones(terrain, grid);
        const before = outcrops(terrain, visible).flat();
        const after = outcrops(terrain, hidden).flat();
        expect(before).toHaveLength(rocks.filter((_, i) => visible[i] === '0').length);
        expect(after).toEqual(
            before.filter(({ x, z }) => Math.floor(x) !== Math.floor(spot.x) || Math.floor(z) !== Math.floor(spot.z)),
        );
        expect(after.length).toBeLessThan(before.length);
        expect(after.some(({ x, z }) => !inPlot(grid, x, z))).toBe(true);
    });
});
