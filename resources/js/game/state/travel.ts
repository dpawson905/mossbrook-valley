import type { SessionStatus, Snapshot, VisitKey } from '../api/types';
import { api, ApiError } from '../api/client';
import { canStand } from '../world/pathfinding';
import { type Visit, visitScene } from '../world/community';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';
import { clearPassage } from './invitation';
import { placePlayerAtSpawn, refreshHome, socialWrite, toast } from './actions';

export function resumeRoom(home: Snapshot, session: SessionStatus) {
    return home.player.demo_expires_at ? '' : (session.visit_room ?? '');
}

function resetScene() {
    runtime.hover = null;
    runtime.view.glideTo = null;
    setState((s) => ({
        phase: 'ready',
        panel: null,
        watch: null,
        room: null,
        screen: null,
        hover: null,
        selection: null,
        planting: null,
        plantTarget: null,
        pending: null,
        angling: null,
        journey: null,
        workshopId: null,
        build: null,
        gear: null,
        preview: null,
        tool: 'explore',
        following: true,
        recenterTick: s.recenterTick + 1,
        nearby: null,
        canClimb: false,
        company: [],
        connection: 'joining',
        scoutSite: null,
        rewards: [],
        mailId: null,
    }));
}
export function showVisit(visit: Visit) {
    if (visit.home.player.id !== visit.landscape.player.id) return;
    const snapshot = visitScene(visit);
    const arrival = !getState().visit;
    if (arrival) {
        placePlayerAtSpawn(snapshot, true);
        resetScene();
    }
    setState({ snapshot, visit, clockOffset: snapshot.server_time * 1000 - Date.now() });
    if (arrival) toast('info', 'Visiting ' + snapshot.world.name + ' · ' + visit.landscape.host.display_name);
}

export function returnToIsland(home: Snapshot) {
    const visit = getState().visit;
    if (!visit) return;
    placePlayerAtSpawn(home);
    const { x, z, facing } = visit.returnTo;
    if (visit.home.world.code === home.world.code && canStand(occupancyOf(home), terrainOf(home.world), x, z)) {
        Object.assign(runtime.player, { x, z, heading: facing, facing });
    }
    resetScene();
    setState({ snapshot: home, visit: null, clockOffset: home.server_time * 1000 - Date.now() });
}

export async function enterVisit(key: VisitKey, recovering = false) {
    const { snapshot: home, visit } = getState();
    if (getState().glen) return { ok: false as const, message: 'Return to the valley before visiting.' };
    if (visit || !home || home.player.demo_expires_at)
        return { ok: false as const, message: 'Sign in first from your own island.' };
    if (!recovering && home.fishing.cast)
        return { ok: false as const, message: 'Reel your line in before setting sail.' };
    const result = await socialWrite(async () => {
        const landscape = recovering && 'room' in key ? await api.resumeVisit(key.room) : await api.visit(key);
        if (home !== getState().snapshot) return;
        const { x, z, facing } = runtime.player;
        showVisit({ home, landscape, returnTo: { x, z, facing } });
        clearPassage();
    });
    if (recovering && !result.ok) {
        toast('info', 'That visit has ended. You’re back on ' + home.world.name + '.');
    }
    return result;
}

export async function endVisit(revoked = false) {
    const { visit, busy } = getState();
    if (!visit || busy) return;
    const result = await socialWrite(async () => {
        try {
            await api.leave(visit.landscape.social.room);
        } catch (error) {
            if (!(error instanceof ApiError) || ![403, 404].includes(error.status)) throw error;
        }
        if (visit === getState().visit) returnToIsland(visit.home);
    });
    if (!result.ok) toast('error', result.message);
    else {
        toast(
            'info',
            revoked ? 'This visit has ended. You’re home.' : 'Welcome home to ' + visit.home.world.name + '.',
        );
        await refreshHome();
    }
}
