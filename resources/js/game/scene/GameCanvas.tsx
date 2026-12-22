import { PuttingGreens } from './PuttingGreens';
import { fernGate, glenField } from '../world/glen';
import { FernGate, GlenScene } from './Glen';
import { Visitors } from './people/Visitors';
import { Camp } from './Camp';
import { SceneCanvas } from './SceneCanvas';
import { Suspense, useMemo, useState, type RefObject } from 'react';
import { NeutralToneMapping, OrthographicCamera, PerspectiveCamera } from 'three';

import type { Snapshot } from '../api/types';
import { useGame } from '../state/store';
import { terrainOf } from '../state/runtime';
import { LivingWater } from './angling/LivingWater';
import { FishingRig } from './angling/Rig';
import { Atmosphere } from './Atmosphere';
import { Bursts } from './Bursts';
import { CabinProps } from './CabinProps';
import { CameraRig } from './CameraRig';
import { Chickens } from './Chickens';
import { Nearby } from './Nearby';
import { Room } from './cabin/Room';
import { MouseLook } from './MouseLook';
import { Controls } from './Controls';
import { Creek } from './Creek';
import { Effects } from './Effects';
import { Farmer } from './Farmer';
import { TrailFinds } from './TrailFinds';
import { Graphics } from './Graphics';
import { Companions } from './Companions';
import { Goats, Cows } from './Goats';
import { Hearts } from './Hearts';
import { Henhouse } from './Henhouse';
import { Homestead, objectPlacement } from './Homestead';
import { Landing } from './Landing';
import { Lanterns } from './Lanterns';
import { Island } from './Island';
import { Markers } from './Markers';
import { Merchant } from './Merchant';
import { Neighbors } from './Neighbors';
import { Placement } from './Placement';

interface GameCanvasProps {
    snapshot: Snapshot;
    skyRef: RefObject<HTMLDivElement | null>;
}

/** The live 3D homestead. Everything inside renders from the latest server snapshot. */
export default function GameCanvas({ snapshot: home, skyRef }: GameCanvasProps) {
    // Canvas reapplies its dpr prop on every React update, including weather and save snapshots.
    const [density, setDensity] = useState(1);
    const glen = useGame((s) => !!s.glen);
    const snapshot = glen ? glenField(home) : home;
    const gate = fernGate(snapshot.world);
    const terrain = terrainOf(snapshot.world);
    const inside = useGame((s) => !!s.room) && !!snapshot.interior;
    const overhead = useGame((state) => state.settings.camera === 'isometric' || !!state.golf) || inside;
    const camera = useMemo(
        () => (overhead ? new OrthographicCamera(-1, 1, 1, -1, 0.1, 260) : new PerspectiveCamera(41, 1, 0.13, 164)),
        [overhead],
    );
    const cabins = useMemo(
        () =>
            snapshot.objects
                .filter((o) => o.kind === 'cabin')
                .map((object) => {
                    const placement = objectPlacement(terrain, object);
                    return { ...placement, id: object.id, y: placement.y - 0.04 };
                }),
        [snapshot.objects, terrain],
    );

    return (
        <SceneCanvas
            shadows="soft"
            // Capping the pixel ratio keeps phones and 4K panels inside a sensible fill-rate budget.
            dpr={density}
            camera={camera}
            onCreated={({ gl }) => {
                gl.toneMapping = NeutralToneMapping;
                gl.toneMappingExposure = 1.03;
                gl.setClearColor(0x000000, 0);
            }}
            aria-label={`${snapshot.world.name}, your homestead. Use WASD to walk, E to interact and L to toggle mouse look.`}
            role="application"
            tabIndex={0}
            className="outline-none"
        >
            <Graphics onDensity={setDensity} />
            <MouseLook />
            {inside && snapshot.interior ? (
                <>
                    <Room layout={snapshot.interior} snapshot={snapshot} skyRef={skyRef} />
                    <Nearby />
                </>
            ) : (
                <>
                    <CameraRig terrain={terrain} snapshot={snapshot} />
                    <Controls />
                    <Nearby />
                    <Atmosphere snapshot={snapshot} terrain={terrain} skyRef={skyRef} />
                    <Island
                        terrain={terrain}
                        glen={glen}
                        objects={snapshot.objects}
                        winter={snapshot.world.season === 'winter'}
                    />
                    {!glen && terrain.valley && <Landing />}
                    {!glen && terrain.valley && snapshot.world.festival === 'lantern' && (
                        <Lanterns world={snapshot.world} terrain={terrain} />
                    )}
                    <Creek
                        terrain={terrain}
                        raining={snapshot.world.weather === 'rain'}
                        stocked={!glen && !!snapshot.world.shoals}
                    />
                    {!glen && snapshot.world.shoals && <LivingWater terrain={terrain} snapshot={snapshot} />}
                    <Farmer snapshot={snapshot} terrain={terrain} avatar={snapshot.player.avatar} />
                    <Effects snapshot={snapshot} terrain={terrain} />
                    {glen ? (
                        <GlenScene snapshot={snapshot} terrain={terrain} />
                    ) : (
                        <>
                            {gate && <FernGate gate={gate} terrain={terrain} />}
                            <Homestead snapshot={snapshot} terrain={terrain} />
                            <PuttingGreens terrain={terrain} objects={snapshot.objects} />
                            {(snapshot.opening || snapshot.bin || snapshot.objects.some((p) => p.kind === 'tent')) && (
                                <Suspense fallback={null}>
                                    <Camp snapshot={snapshot} terrain={terrain} />
                                </Suspense>
                            )}
                            {snapshot.treasure && <TrailFinds terrain={terrain} treasure={snapshot.treasure} />}
                            <Suspense fallback={null}>
                                {cabins.map((cabin) => (
                                    <CabinProps key={cabin.id} cabin={cabin} />
                                ))}
                            </Suspense>
                            <Visitors terrain={terrain} />
                            <FishingRig snapshot={snapshot} />
                            <Henhouse snapshot={snapshot} terrain={terrain} />
                            <Chickens snapshot={snapshot} terrain={terrain} />
                            <Goats snapshot={snapshot} terrain={terrain} />
                            <Cows snapshot={snapshot} terrain={terrain} />
                            <Companions snapshot={snapshot} terrain={terrain} />
                            <Merchant world={snapshot.world} merchant={snapshot.merchant} terrain={terrain} />
                            <Neighbors snapshot={snapshot} terrain={terrain} />
                            <Bursts terrain={terrain} />
                            <Hearts terrain={terrain} />
                            <Placement snapshot={snapshot} terrain={terrain} />
                            <Markers snapshot={snapshot} terrain={terrain} />
                        </>
                    )}
                </>
            )}
        </SceneCanvas>
    );
}
