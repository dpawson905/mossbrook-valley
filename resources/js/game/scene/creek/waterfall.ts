import { LEDGE } from '../../world/landscape';
import { smoothstep } from '../../world/random';
import { WATER_LEVEL } from '../../world/terrain';

export const BASIN_LEVEL = WATER_LEVEL + 0.009;

/** Distance downstream from the ledge to the middle of the splash. */
export const FALL_RUN = 0.74;

/**
 * Throw the fast water forward above its bed. At constant horizontal speed the distance
 * travelled grows with the square root of the drop. Water against the rock hugs the shelf.
 * Offset just the existing surface vertices, leaving the banks and playable pools fixed.
 */
export function spillway(across: number, along: number, rise: number): number {
    if (along <= -0.25 || along >= 1 || Math.abs(across) >= 0.875) return 0;
    const flight = Math.sqrt(Math.max(0, 1 - rise / LEDGE));
    const lip = -0.046 + 0.026 * Math.sin(across * 10) - 0.018 * Math.cos(across * 17);
    const splash = FALL_RUN + 0.036 * Math.cos(across * 12 + 1) + 0.015 * Math.sin(across * 21);
    const run = lip + (splash - lip) * flight;
    const free = smoothstep(0.875, 0.4, Math.abs(across)) * smoothstep(-0.25, -0.05, along);
    const shift = rise > 0 ? run - along : (splash - 0.68) * smoothstep(1, 0.68, along);
    return free * Math.max(0, shift);
}

/** Both falls use the same tiling noise and light as the creek. */
export const FALLING_WATER = /* glsl */ `
    // Map each height back to its time in flight so a streak stretches and speeds up as it falls.
    vec4 fallingWater(vec2 lip, float down, float film, float speed) {
        float flight = sqrt(down + 0.004) - 0.063 + min(0.0, lip.y + 0.04);
        float travel = flight - uTime * speed;
        float across = lip.x * (1.0 + 0.11 * flight + 0.18 * (1.0 - film));
        vec4 fold = texture2D(uNoise, vec2(across * 1.03, 0.094 * flight - uTime * 0.05));
        float lane = across + (fold.a - 0.5) * 0.085;
        vec4 jet = texture2D(uNoise, vec2(lane * 2.34, travel * 0.47));
        vec4 wash = texture2D(uNoise, vec2(lane * 3.3, travel * 2.43));
        float bend = lane + (jet.b - 0.5) * (0.019 + 0.045 * down) + (wash.a - 0.5) * (0.012 + 0.022 * down);
        vec4 lace = texture2D(uNoise, vec2(bend * 5.8, travel * 0.84 + 0.036 * jet.r));
        vec4 spray = texture2D(uNoise, vec2(bend * 10.4, travel * 6.1));

        // A few thick ropes carry the white water. Darker, thin folds run back against the rock.
        float edge = smoothstep(0.44, 0.85, abs(across) + 0.13 * (fold.a - 0.5));
        float density = 0.4 * fold.b + 0.34 * jet.a + 0.26 * lace.b;
        float streams = smoothstep(0.41, 0.7, density + 0.055 * down);
        float threads = smoothstep(0.51, 0.84, 0.66 * lace.a + 0.34 * spray.b);
        float broken = smoothstep(0.46, 0.86, 0.6 * spray.a + 0.4 * jet.b);
        float foot = smoothstep(0.73, 1.05, down + 0.18 * (wash.a - 0.5) + 0.19 * (spray.a - 0.5));
        float lipLight = 1.0 - smoothstep(0.0, 0.14, abs(flight - 0.06 + 0.13 * (jet.a - 0.5)));
        float foam = streams * (0.32 + 0.37 * lace.a) + threads * 0.34 + broken * down * 0.27;
        foam = min(1.0, foam + lipLight * (0.14 + 0.45 * lace.b));
        foam = mix(foam, 0.26 + 0.65 * spray.b, foot);
        vec3 water = mix(vec3(0.014, 0.17, 0.21), vec3(0.075, 0.56, 0.61), fold.a + down * 0.19);
        vec3 white = vec3(0.87, 1.0, 1.06);
        vec3 color = mix(water, white, foam) * (1.0 - edge * 0.56);
        return vec4(color * uLight, 0.68 + foam * 0.31);
    }
`;

export const FALLS_FRAGMENT = /* glsl */ `
    #ifdef LEDGE_FALLS
        ${FALLING_WATER}
    #endif

    #if defined(LEDGE_FALLS) || defined(GLEN_FALLS_Z)
        // Coordinates across and downstream from the line of impact. Broken, overlapping fronts
        // tip the reflections instead of painting rings onto the pool.
        vec4 plungePool(vec2 p, vec4 swell, vec4 ripple) {
            if (abs(p.x) > 2.1 || abs(p.y) > 1.8) return vec4(0.0);
            vec2 q = p + (swell.ba - 0.5) * 0.17;
            vec2 outward = vec2(q.x - clamp(q.x, -0.41, 0.41), q.y);
            float distanceOut = length(outward);
            float energy = 1.0 - smoothstep(0.04, 1.56, distanceOut);
            vec2 drift = vec2(p.x / (1.0 + max(p.y, 0.0) * 0.46), p.y - uTime * 0.43);
            vec4 froth = texture2D(uNoise, drift * 4.7 + 0.20 * (ripple.rg - 0.5));
            float front = distanceOut + 0.2 * (ripple.a - 0.5) + 0.17 * (froth.b - 0.5);
            float bubbles = 1.0 - smoothstep(0.06, 0.72, front + 0.21 * (swell.a - 0.5));
            float foam = bubbles * (0.22 + 0.79 * smoothstep(0.29, 0.68, froth.a));
            foam += energy * smoothstep(0.59, 0.82, froth.b * 0.72 + ripple.b * 0.28) * 0.57;

            float left = length((q + vec2(0.36, 0.0)) * vec2(0.69, 1.0));
            float right = length((q - vec2(0.33, 0.06)) * vec2(0.8, 1.0));
            float push = sin(20.0 * left - uTime * 7.5) + sin(27.0 * right - uTime * 9.3);
            foam += smoothstep(1.0, 1.84, push) * ripple.a * energy * 0.49;
            vec2 slope = outward * (push * energy * 0.11 / (distanceOut + 0.08));
            return vec4(slope, energy, min(1.0, foam));
        }
    #endif
`;
