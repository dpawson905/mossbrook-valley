import { LEDGE } from '../../world/landscape';
import { WATER_LEVEL } from '../../world/terrain';
import { SHORE_RANGE, SPEED_LIMIT } from './flow';
import { BASIN_LEVEL, FALL_RUN, FALLS_FRAGMENT } from './waterfall';

const literal = (value: number): string => value.toFixed(4);

/** Attributes every creek ribbon carries, and the varyings both the surface and the bed read. */
const STREAM_VARYINGS = /* glsl */ `
    varying vec2 vStream;
    varying vec2 vFlowUv;
    varying float vDepth;
    varying float vFade;
`;

export const SURFACE_VERTEX = /* glsl */ `
    attribute vec2 stream;
    attribute vec2 flowUv;
    attribute vec2 heading;
    attribute float waterDepth;
    attribute float fade;
    ${STREAM_VARYINGS}
    varying vec2 vHeading;
    varying vec3 vWorld;
    #include <fog_pars_vertex>

    void main() {
        vStream = stream;
        vFlowUv = flowUv;
        vHeading = heading;
        vDepth = waterDepth;
        vFade = fade;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorld = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

/**
 * The moving surface. Patterns ride the baked current: the mean drift scrolls without end, and only
 * each fragment's departure from it is applied as a short, looping distortion that two out-of-step
 * samples cross-fade to hide. Everything bright is a thin line or a point, never a filled shape.
 * The creek drifts at its mean current; a branch that runs from a race to a still pool drifts no
 * faster than a breath of wind and leaves all the rest to the distortion.
 */
export const SURFACE_FRAGMENT = /* glsl */ `
    uniform float uTime;
    uniform float uDrift;
    uniform float uRain;
    uniform sampler2D uCurrent;
    uniform sampler2D uRocks;
    uniform sampler2D uNoise;
    uniform vec3 uDeep;
    uniform vec3 uShallow;
    uniform vec3 uLight;
    uniform vec3 uSky;
    uniform vec3 uHorizon;
    uniform vec3 uSun;
    uniform vec3 uSunDir;
    ${STREAM_VARYINGS}
    varying vec2 vHeading;
    varying vec3 vWorld;
    #include <fog_pars_fragment>

    const float SPEED_LIMIT = ${literal(SPEED_LIMIT)};
    const float SHORE_RANGE = ${literal(SHORE_RANGE)};
    const float CYCLE = 2.8;

    float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
    }

    // Noise carried downstream by the current at this fragment.
    vec4 carried(vec2 slip, vec2 scale, float stagger, vec2 shift) {
        float phase = fract(uTime / CYCLE + stagger);
        float other = fract(phase + 0.5);
        vec2 base = vec2(vStream.x - uDrift * uTime, vStream.y);
        vec4 first = texture2D(uNoise, (base - slip * (phase - 0.5) * CYCLE) * scale + shift);
        vec4 second = texture2D(uNoise, (base - slip * (other - 0.5) * CYCLE) * scale + shift + vec2(0.37, 0.61));
        return mix(first, second, abs(phase * 2.0 - 1.0));
    }

    // One small, thin ring per cell, now and then, each in a new spot.
    float rainRing(vec2 p, float offset) {
        vec2 cell = floor(p);
        vec2 local = fract(p) - 0.5;
        float seed = hash21(cell + offset);
        float clock = uTime * 0.6 + seed * 9.0;
        float age = fract(clock);
        float turn = floor(clock);
        float struck = step(0.62, hash21(cell + turn * 1.37 + offset + 1.9));
        vec2 centre = (vec2(hash21(cell + turn * 0.73 + 3.1), hash21(cell + turn * 1.11 + 7.7)) - 0.5) * 0.5;
        float radius = 0.03 + age * 0.19;
        float ring = 1.0 - smoothstep(0.0, 0.032, abs(length(local - centre) - radius));
        return ring * (1.0 - age) * (1.0 - age) * struck;
    }

    // Pinpoints of light that wink on and off, each on its own clock, in under half the cells.
    float sunFlecks(vec2 p) {
        vec2 cell = floor(p);
        vec2 local = fract(p) - 0.5;
        float seed = hash21(cell);
        float other = hash21(cell + 17.3);
        vec2 centre = (vec2(seed, other) - 0.5) * 0.56;
        float wink = pow(max(0.0, sin(uTime * (1.1 + other * 2.6) + seed * 43.0)), 14.0);
        float size = 0.09 + 0.1 * fract(seed * 7.7);
        float soften = max(fwidth(p.x), fwidth(p.y));
        float spark = 1.0 - smoothstep(size * 0.4, size + soften, length(local - centre));
        return spark * wink * step(0.58, fract(seed * 3.1 + other));
    }

    ${FALLS_FRAGMENT}

    void finishWater(vec4 water) {
        gl_FragColor = vec4(water.rgb, water.a * smoothstep(0.0, 0.03, vDepth) * vFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
    }

    void main() {
        #ifdef LEDGE_FALLS
            vec2 lip = vWorld.xz - LEDGE_FALLS;
            float height = vWorld.y - (${literal(BASIN_LEVEL)});
            float crest = smoothstep(-0.26, 0.08, lip.y);
            float fall = crest * smoothstep(0.001, 0.095, height);
            vec4 curtain = vec4(0.0);
            if (fall > 0.0) {
                curtain = fallingWater(lip, clamp(1.0 - height / ${literal(LEDGE)}, 0.0, 1.0), vFade, 1.27);
                // The vertical face needs no bed reflections, shore ripples or rain rings.
                if (fall >= 1.0) {
                    finishWater(curtain);
                    return;
                }
            }
        #endif
        vec4 flow = texture2D(uCurrent, vFlowUv);
        vec4 rock = texture2D(uRocks, vFlowUv);
        vec2 current = (flow.rg * 2.0 - 1.0) * SPEED_LIMIT;
        float churn = flow.b;
        float pace = length(current);
        float lively = smoothstep(0.03, 0.45, pace);
        float racing = smoothstep(0.6, 1.15, pace);
        vec2 slip = current - vec2(uDrift, 0.0);
        float depth = max(vDepth, 0.0);
        float stagger = texture2D(uNoise, vStream * 0.045).a * 1.7;

        vec4 swell = carried(slip, vec2(0.2, 0.34), stagger, vec2(0.0));
        vec4 ripple = carried(slip, vec2(0.62, 0.9), stagger + 0.37, vec2(0.21, 0.43));
        vec4 strand = carried(slip, vec2(0.085, 0.52), stagger + 0.71, vec2(0.63, 0.17));

        // Surface normal from two scales of ripple, flattening out where the water stands still.
        vec2 tilt = (swell.rg - 0.5) * 0.55 + (ripple.rg - 0.5) * (0.5 + churn * 0.6 + racing * 0.35);
        tilt *= 0.28 + 0.72 * lively;
        vec2 downstream = normalize(vHeading);
        vec2 crosswise = vec2(-downstream.y, downstream.x);
        vec2 lean = downstream * tilt.x + crosswise * tilt.y;
        #if defined(LEDGE_FALLS) || defined(GLEN_FALLS_Z)
            vec4 impact = vec4(0.0);
        #endif
        #ifdef LEDGE_FALLS
            vec2 landing = lip - vec2(0.0, ${literal(FALL_RUN)});
            if (height < 0.095) impact = plungePool(landing, swell, ripple);
            lean += impact.xy;
        #elif defined(GLEN_FALLS_Z)
            vec2 glen = vec2(GLEN_FALLS_Z - vWorld.z, vWorld.x - 0.1);
            impact = plungePool(glen, swell, ripple);
            lean += vec2(impact.y, -impact.x);
        #endif
        vec3 normal = normalize(vec3(-lean.x, 1.0, -lean.y));

        // Clear over the shallows, gathering into teal where the bed drops away and toward green in
        // the deepest run. Long bands of light and shade ride the fast water; broad ones the slack.
        float body = 1.0 - exp(-depth * 6.5);
        vec3 color = mix(uShallow, uDeep, smoothstep(0.03, 0.4, depth + (swell.b - 0.5) * 0.08));
        color = mix(color, uDeep * vec3(0.55, 0.98, 0.8), smoothstep(0.27, 0.42, depth) * 0.4);
        float band = (strand.b - 0.5) * lively;
        // A pool deeper than the creek ever runs is as clear, but gives less of the light back.
        float pooled = smoothstep(0.45, 0.95, depth);
        color *= (1.0 + (swell.a - 0.5) * 0.2 + band * 0.26 - pooled * 0.18) * uLight;
        float alpha = mix(0.08, 0.42, body) + max(0.0, -band) * 0.1 * body + pooled * 0.06;

        // The sky rides the ripples, strongest where they tip away from the eye, and lies along the
        // crests of those bands as ribbons that show the more the lower the eye looks.
        vec3 view = normalize(cameraPosition - vWorld);
        float fresnel = 0.035 + 0.965 * pow(1.0 - clamp(dot(normal, view), 0.0, 1.0), 4.0);
        vec3 mirrored = reflect(-view, normal);
        vec3 sky = mix(uHorizon, uSky, smoothstep(-0.1, 0.75, mirrored.y));
        float sheen = clamp(fresnel * 2.0, 0.0, 0.5);
        float ribbon = smoothstep(0.52, 0.72, strand.b) * lively;
        color = mix(color, sky, sheen) + sky * ribbon * (0.07 + 0.3 * sheen);
        alpha = mix(alpha, 1.0, sheen * 0.7);

        // Sun or moon caught on the few facets tipped just right, and winking off scattered ripples
        // whatever the hour, in patches that drift down with the water.
        vec3 sunward = normalize(mix(uSunDir, reflect(-view, vec3(0.0, 1.0, 0.0)), 0.7));
        float glint = pow(max(dot(normal, normalize(sunward + view)), 0.0), 520.0);
        glint = smoothstep(0.25, 0.9, glint) * (0.35 + 0.65 * lively);
        float fleck = sunFlecks((vStream - vec2(uDrift * uTime, 0.0)) * vec2(9.0, 13.0));
        fleck *= smoothstep(0.34, 0.62, swell.a + (ripple.b - 0.5) * 0.4) * (0.35 + 0.65 * lively);
        fleck *= clamp(0.55 + fresnel * 3.0, 0.0, 1.0) * smoothstep(0.02, 0.1, depth);

        // Foam threads: crests of long noise stretched down the current, where the water is worked up.
        float threadWidth = fwidth(strand.g) * 1.3 + 0.004;
        float thread = 1.0 - smoothstep(threadWidth * 0.5, threadWidth * 1.5, abs(strand.g - 0.5));
        thread *= smoothstep(0.5, 0.66, strand.b) * smoothstep(0.42, 0.62, ripple.a);
        float worked = max(lively, churn * 0.85);
        float threads = thread * worked * clamp(0.16 + churn * 0.9 + racing * 0.35, 0.0, 1.0);

        // Where water meets stone: a broken collar of froth, heaviest on the face the current drives
        // into, a standing ripple ahead of it, and fine rings lapping out from the waterline.
        float gap = rock.r * SHORE_RANGE;
        float pressure = rock.g;
        float upstream = rock.b * 2.0 - 1.0;
        float drive = mix(0.42, 1.0, pressure);
        float reach = (0.012 + 0.05 * ripple.a) * (0.6 + 0.4 * upstream) * drive;
        float collar = (1.0 - smoothstep(reach * 0.55, reach, gap)) * smoothstep(0.36, 0.56, strand.a) * drive;
        float bowAt = 0.15 + 0.02 * sin(uTime * 1.1 + vStream.x * 3.0);
        float bow = 1.0 - smoothstep(0.008, 0.022, abs(gap - bowAt));
        bow += (1.0 - smoothstep(0.008, 0.022, abs(gap - bowAt - 0.13))) * 0.45;
        bow *= smoothstep(0.2, 0.75, upstream) * smoothstep(0.3, 0.6, swell.a) * 0.5 * pressure;
        float ringGrain = fwidth(gap) * 90.0;
        float rings = smoothstep(0.82 - ringGrain, 0.98, sin((gap - uTime * 0.06) * 90.0 + swell.b * 6.0));
        rings *= (1.0 - smoothstep(0.03, 0.2, gap)) * smoothstep(0.006, 0.02, gap);
        rings *= smoothstep(0.35, 0.6, ripple.a) * (0.2 + 0.3 * pressure) * (1.0 - smoothstep(0.6, 1.4, ringGrain));
        // The V each stone trails, brightest along its two arms.
        float arms = flow.a * (0.25 + 0.75 * smoothstep(0.4, 0.62, ripple.a * 0.5 + strand.b * 0.5)) * 0.65;

        // A thin line of light lapping at the shore.
        float lapAt = 0.03 + 0.01 * sin(uTime * 0.8 + vStream.x * 2.3 + swell.b * 4.0);
        float lap = (1.0 - smoothstep(0.008, 0.022, abs(vDepth - lapAt))) * 0.42;

        float rain = (rainRing(vStream * 1.5, 0.0) + rainRing(vStream * 1.5 + 0.5, 4.7)) * uRain * 0.55;

        float white = clamp(threads * 0.7 + collar * 0.9 + bow + arms + rings + lap + rain, 0.0, 1.0);
        #if defined(LEDGE_FALLS) || defined(GLEN_FALLS_Z)
            color = mix(color, uLight * vec3(0.12, 0.65, 0.68), impact.z * 0.61);
            glint *= 1.0 - impact.z * 0.72;
            white = mix(white * (1.0 - 0.7 * impact.z), 1.0, impact.w);
            alpha = max(alpha, impact.z * 0.73);
        #endif
        vec3 cream = uLight * vec3(0.94, 1.0, 1.06);
        color = mix(color, cream, white);
        color += uSun * (glint + fleck * 0.85);
        alpha = clamp(max(alpha, white * 0.92) + glint + fleck * 0.7, 0.0, 1.0);
        vec4 water = vec4(color, alpha);
        #ifdef LEDGE_FALLS
            water = mix(water, curtain, fall);
        #endif
        finishWater(water);
    }
`;

export const FISH_VERTEX_PARS = /* glsl */ `
    attribute vec3 swim;
    attribute float sway;
`;

/** Bends a fish modelled nose-to-+x: a travelling wave, a bow into the turn, and fanning pectorals. */
export const FISH_VERTEX = /* glsl */ `
    float tailward = smoothstep(0.3, -0.5, position.x);
    float fromMiddle = position.x - 0.1;
    transformed.z += sin(swim.x - position.x * 6.0) * swim.y * (0.01 + tailward * tailward * 0.11);
    transformed.z += swim.z * fromMiddle * fromMiddle;
    transformed.z += sway * (0.5 + 0.5 * sin(swim.x * 0.7)) * swim.y * 0.035;
`;

/** Water takes the colour out of whatever is under it, so a fish's own colours are pushed to carry through. */
export const FISH_FRAGMENT = /* glsl */ `
    float fishGrey = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    diffuseColor.rgb = clamp(mix(vec3(fishGrey), diffuseColor.rgb, 1.5) * 1.16, 0.0, 1.0);
`;

/** A little light of its own, so a fish in the deep green of mid-channel still reads. */
export const FISH_GLOW = /* glsl */ `
    totalEmissiveRadiance += diffuseColor.rgb * 0.16;
`;

export const ROCK_VERTEX_PARS = /* glsl */ `
    varying vec3 vRockWorld;
`;

export const ROCK_VERTEX = /* glsl */ `
    vec4 rockWorld = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
        rockWorld = instanceMatrix * rockWorld;
    #endif
    vRockWorld = (modelMatrix * rockWorld).xyz;
`;

export const ROCK_FRAGMENT_PARS = /* glsl */ `
    uniform float uCreekTime;
    varying vec3 vRockWorld;

    const float WATER_LEVEL = ${literal(WATER_LEVEL)};

    // Height above the water of this point on the stone, with the surface rocking gently against it.
    float rockAbove() {
        float lapping = sin(vRockWorld.x * 9.0 + uCreekTime * 1.3) * sin(vRockWorld.z * 8.0 - uCreekTime * 0.9);
        return vRockWorld.y - WATER_LEVEL + lapping * 0.01;
    }
`;

/**
 * Seats a stone in the water: dark and soaked just above the waterline with a thread of reflected
 * light along it, and below it fading into the colour of the depths so nothing hangs under the stone.
 */
export const ROCK_FRAGMENT = /* glsl */ `
    float rockHeight = rockAbove();
    float soaked = 1.0 - smoothstep(0.0, 0.075, rockHeight);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.47, 0.52, 0.55), soaked);
    float sunk = smoothstep(0.0, -0.22, rockHeight);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.3, 0.31), sunk * 0.8);
    float brim = (1.0 - smoothstep(0.0, 0.012, abs(rockHeight - 0.008))) * step(0.0, rockHeight + 0.004);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.88, 0.92), brim * 0.5);
`;

/** Wet stone shines where dry stone is matt. */
export const ROCK_ROUGHNESS = /* glsl */ `
    roughnessFactor = mix(roughnessFactor, 0.34, 1.0 - smoothstep(0.0, 0.075, rockAbove()));
`;

export const BED_VERTEX_PARS = /* glsl */ `
    attribute vec2 stream;
    attribute vec2 flowUv;
    attribute float waterDepth;
    attribute float fade;
    ${STREAM_VARYINGS}
    varying vec2 vGround;
`;

export const BED_VERTEX = /* glsl */ `
    vStream = stream;
    vFlowUv = flowUv;
    vDepth = waterDepth;
    vFade = fade;
    vGround = position.xz;
`;

export const BED_FRAGMENT_PARS = /* glsl */ `
    uniform float uCreekTime;
    uniform float uDrift;
    uniform sampler2D uNoise;
    uniform sampler2D uRocks;
    ${STREAM_VARYINGS}
    varying vec2 vGround;

    vec2 bedHash(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
    }

    // Loose pebbles lying apart on the sand, each its own oval turned its own way. x is how much of
    // this spot a stone covers, y picks its colour, z lights the side it turns to the sun and w is
    // the soft shade it throws on the sand beside it. Only the share of cells given hold a stone at all.
    vec4 pebbles(vec2 p, float cover) {
        vec2 cell = floor(p);
        vec2 local = fract(p);
        float nearest = 8.0;
        vec2 toStone = vec2(0.0);
        vec2 pick = vec2(0.0);
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                vec2 offset = vec2(float(i), float(j));
                vec2 jitter = bedHash(cell + offset);
                vec2 toward = offset + jitter * 0.8 + 0.1 - local;
                float turn = jitter.x * 6.2832;
                vec2 axis = vec2(cos(turn), sin(turn));
                vec2 oval = vec2(dot(toward, axis), dot(toward, vec2(-axis.y, axis.x)) * (1.2 + jitter.y * 0.6));
                float distance2 = dot(oval, oval);
                if (distance2 < nearest) {
                    nearest = distance2;
                    toStone = toward;
                    pick = jitter;
                }
            }
        }
        float size = mix(0.2, 0.45, fract(pick.x * 7.31 + pick.y * 3.17));
        float present = step(fract(pick.y * 5.13 + pick.x * 9.7), cover);
        float rim = sqrt(nearest);
        float stone = (1.0 - smoothstep(size - 0.1, size, rim)) * present;
        vec2 sunSide = vec2(-0.6, -0.8);
        float relief = clamp(0.5 - dot(toStone, sunSide) / size * 0.55, 0.0, 1.0);
        float shade = (1.0 - smoothstep(size * 0.7, size + 0.2, length(toStone + sunSide * 0.1))) * present;
        return vec4(stone, fract(pick.x * 3.7 + pick.y * 1.9), relief, shade);
    }

    // Slate, tan, pale and the odd rust-red stone.
    vec3 pebbleTone(float pick) {
        vec3 tone = mix(vec3(0.33, 0.37, 0.39), vec3(0.56, 0.47, 0.34), smoothstep(0.0, 0.45, pick));
        tone = mix(tone, vec3(0.7, 0.66, 0.56), smoothstep(0.5, 0.78, pick));
        return mix(tone, vec3(0.5, 0.36, 0.27), smoothstep(0.86, 0.95, pick));
    }

    // Light gathered by the rippled surface: bright where two drifting swells cross, so the lines
    // wander and break like the real thing instead of meshing into a net.
    float caustics(vec2 p, float t) {
        float first = texture2D(uNoise, p * 0.41 + vec2(t * 0.021, t * 0.013)).b;
        float second = texture2D(uNoise, p * 0.56 + vec2(0.37 - t * 0.017, 0.61 + t * 0.019)).b;
        return pow(clamp(1.0 - abs(first - second) * 5.5, 0.0, 1.0), 6.0);
    }
`;

/**
 * Replaces the flat diffuse colour of the bed with dappled sand and drifts of loose pebbles, cooled
 * by the water over them, lit by wandering caustics and shaded where a boulder stands on it.
 */
export const BED_FRAGMENT = /* glsl */ `
    float bedWater = max(vDepth, 0.0);
    float drift = texture2D(uNoise, vGround * 0.057).b;
    float patchy = texture2D(uNoise, vGround * 0.19 + 0.31).a;
    float speck = texture2D(uNoise, vGround * 1.3).a;
    vec3 sand = mix(vec3(0.66, 0.58, 0.42), vec3(0.52, 0.47, 0.35), smoothstep(0.3, 0.7, patchy));
    sand *= 0.93 + 0.14 * speck;
    // Stones gather in the deeper run and in drifts; the shallows and the bars between stay sand.
    float cover = smoothstep(0.06, 0.3, bedWater) * 0.55 + (drift - 0.5) * 1.5 + (patchy - 0.5) * 0.5;
    cover = clamp(cover, 0.0, 0.92);
    vec4 cobble = pebbles(vGround * 8.5, cover);
    vec4 gravel = pebbles(vGround * 19.0 + 7.3, cover * 0.8 + 0.1);
    // Gravel finer than a pixel would only shimmer, so it melts back into the sand from far off.
    gravel.xw *= 1.0 - smoothstep(0.35, 0.9, fwidth(vGround.x) * 19.0);
    vec3 bed = sand * (1.0 - gravel.w * 0.1);
    bed = mix(bed, pebbleTone(gravel.y) * (0.84 + 0.28 * gravel.z), gravel.x * 0.85);
    bed *= 1.0 - cobble.w * 0.18;
    bed = mix(bed, pebbleTone(cobble.y) * (0.8 + 0.34 * cobble.z), cobble.x);
    bed = mix(sand, bed, 0.2 + 0.8 * smoothstep(0.02, 0.16, bedWater));
    // Deeper water takes the warmth out of the light before it reaches the stones.
    bed *= mix(vec3(1.0), vec3(0.5, 0.86, 0.9), smoothstep(0.04, 0.4, bedWater));
    // The glow of the water column itself lives down here, beneath the fish, so it never veils them.
    bed = mix(bed, vec3(0.05, 0.42, 0.52), smoothstep(0.06, 0.4, bedWater) * 0.6);
    // The floor of a pool deeper than the creek ever runs lies dimmer still.
    bed *= 1.0 - 0.2 * smoothstep(0.45, 0.95, bedWater);
    vec2 lit = vec2(vStream.x - uCreekTime * uDrift, vStream.y);
    float sunlit = texture2D(uNoise, lit * 0.11 + vec2(0.0, uCreekTime * 0.004)).a;
    bed *= 0.86 + 0.26 * sunlit;
    bed *= 1.0 + caustics(lit, uCreekTime) * smoothstep(0.02, 0.14, bedWater) * (0.25 + 0.35 * sunlit);
    // A boulder shades the bed it stands on, deepest hard against it and gone a hand's width out.
    float seat = 1.0 - smoothstep(0.0, 0.24, texture2D(uRocks, vFlowUv).r * ${literal(SHORE_RANGE)} + (patchy - 0.5) * 0.1);
    bed *= 1.0 - seat * seat * 0.45;
    float under = smoothstep(-0.004, 0.02, vDepth);
    diffuseColor.rgb = mix(vec3(0.45, 0.36, 0.22), bed, under);
    diffuseColor.a = mix(0.55 * smoothstep(-0.06, -0.012, vDepth), 1.0, under) * vFade;
`;
