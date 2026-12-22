import { playGolf } from './golf';
import { isSeat, restLabel } from '../world/rest';
import { seatTaken, takeRest } from './rest';
import { api } from '../api/client';
import type { Crop, Snapshot } from '../api/types';
import { donationSite, isFounder, mine, ownerOf } from '../world/community';
import { cropName } from '../world/names';
import { pointingAt } from '../world/reach';
import type { Footprint } from '../world/grid';
import { withinReach } from '../world/pathfinding';
import type { Selection } from './store';
import { getState } from './store';
import { runtime } from './runtime';
import { sparkles } from './company';
import { refreshHome, toast, togglePanel, visitAction, write } from './actions';
import { approachAnimal } from './animalReach';
import { beginErrand } from './errand';

export function helpable(c: Crop, now: number) {
    return !c.ripe && c.ready_at > now && !c.visitor_boosted;
}
function mayWriteMail(snapshot: Snapshot) {
    const { visit } = getState();
    return visit
        ? visit.landscape.permissions.note
        : isFounder(snapshot) && snapshot.social?.inbox && !snapshot.player.demo_expires_at;
}

async function lendHand(action: 'water' | 'pet', id: number, site: Footprint) {
    const { snapshot, visit, clockOffset, busy } = getState();
    const room = snapshot?.social?.room;
    if (!snapshot || !room || busy) return;
    let crop: Crop | undefined;
    if (action === 'water') {
        crop = [...snapshot.crops, ...snapshot.orchard].find((c) => c.id === id);
        if (
            !crop ||
            mine(snapshot, crop) ||
            site.x !== crop.x ||
            site.z !== crop.z ||
            !helpable(crop, (Date.now() + clockOffset) / 1000)
        ) {
            toast('info', 'This planting is all set.');
            return;
        }
    } else {
        const animal = runtime.animals.get(id);
        if (!animal || Math.hypot(animal.x - runtime.player.x, animal.z - runtime.player.z) > 2.6) {
            toast('info', 'Come a little closer to give a pat.');
            return;
        }
    }
    sparkles({ id, x: site.x, z: site.z }, action, true);
    const result = visit
        ? await visitAction((room) => (action === 'water' ? api.visitWater(room, id, site) : api.visitPet(room, id)))
        : await write(() => (action === 'water' ? api.helpWater(room, id, site) : api.helpPet(room, id)));
    if (getState().snapshot?.world.code !== snapshot.world.code) return;
    if (result.ok) {
        sparkles({ id, x: site.x, z: site.z }, action);
        if (!visit) toast('success', getState().snapshot?.message ?? 'Thanks for helping out.');
    } else {
        toast('info', result.message);
        void refreshHome();
    }
}

function go(area: Footprint, label: string, run: () => void) {
    const { player } = runtime;
    if (withinReach(area, player.x, player.z)) {
        run();
        return;
    }
    if (
        beginErrand({
            area,
            key: 'help/' + label + '/' + area.x + '/' + area.z,
            arrive: () => {
                run();
                return 'done';
            },
        }) === 'unreachable'
    )
        toast('info', 'Try coming around the other side.');
}

export function sharedTarget(snapshot: Snapshot, picked: Selection) {
    const { visit, tool, gear } = getState();
    if (picked.type === 'object' && tool === 'explore' && !gear) {
        const item = snapshot.objects.find((o) => o.id === picked.id);
        if (item?.kind === 'mini_golf' && !item.under_construction) {
            playGolf(item.id);
            return true;
        }
        if (item && isSeat(item)) {
            takeRest(item.id);
            return true;
        }
    }
    if (!snapshot.social || snapshot.player.demo_expires_at) return false;
    if (picked.type === 'animal') {
        const a = snapshot.animals.find((item) => item.id === picked.id);
        if (!a || (!visit && mine(snapshot, a))) return false;
        approachAnimal(a.id, (area) => void lendHand('pet', a.id, area));
        return true;
    }
    if (picked.type === 'crop') {
        const c = [...snapshot.crops, ...snapshot.orchard].find((item) => item.id === picked.id);
        if (!c || (!visit && mine(snapshot, c))) return false;
        const area = { x: c.x, z: c.z, width: 1, depth: 1 };
        go(area, 'water', () => void lendHand('water', c.id, area));
        return true;
    }
    const obj = snapshot.objects.find((item) => item.id === picked.id);
    if (!obj) return false;
    if (obj.kind === 'mailbox' && mayWriteMail(snapshot)) {
        go(obj, 'mail', () => togglePanel('mailbox'));
        return true;
    }
    if (!visit && (mine(snapshot, obj) || obj.owner_id === null)) return false;
    const name = ownerOf(snapshot, obj)?.display_name ?? visit?.landscape.host.display_name;
    toast('info', name ? 'This belongs to ' + name + '.' : 'This is part of the island.');
    return true;
}

function inFront(area: Footprint) {
    const p = runtime.player;
    const x = Math.max(area.x + 0.5, Math.min(area.x + area.width - 0.5, p.x + Math.sin(p.heading)));
    const z = Math.max(area.z + 0.5, Math.min(area.z + area.depth - 0.5, p.z + Math.cos(p.heading)));
    return withinReach(area, p.x, p.z) ? pointingAt(p, x, z, 1.82) : Infinity;
}

export function facingOccupiedSeat() {
    const { gear, tool, seated } = getState();
    return tool === 'explore' && !gear && seated.some(({ seat }) => Number.isFinite(inFront(seat)));
}

export function nearShared(snapshot: Snapshot) {
    const { visit, clockOffset, tool, gear } = getState();
    if (!snapshot.social || snapshot.player.demo_expires_at || gear || !['explore', 'water'].includes(tool))
        return null;
    let best = Infinity;
    let action: { label: string; area: Footprint; run: () => void } | null = null;
    function offer(label: string, area: Footprint, run: () => void) {
        const score = inFront(area);
        if (score >= best) return;
        action = { label, area, run };
        best = score;
    }
    if (tool === 'explore') {
        const bin = donationSite(snapshot);
        if (bin) offer('Donation bin', bin, () => togglePanel('donations'));
        const canWrite = mayWriteMail(snapshot);
        for (const o of snapshot.objects) {
            if (canWrite && o.kind === 'mailbox')
                offer(visit ? 'Leave a note' : 'Read guestbook', o, () => togglePanel('mailbox'));
            if (o.kind === 'mini_golf' && !o.under_construction && (visit || !mine(snapshot, o)))
                offer('Play mini golf', o, () => playGolf(o.id));
            if (isSeat(o) && !seatTaken(o.id) && (visit || !mine(snapshot, o)))
                offer(restLabel(o), o, () => takeRest(o.id));
        }
        for (const a of snapshot.animals) {
            if (!visit && mine(snapshot, a)) continue;
            const at = runtime.animals.get(a.id) ?? a;
            const area = { x: Math.floor(at.x), z: Math.floor(at.z), width: 1, depth: 1 };
            offer('Pet ' + a.name, area, () => void lendHand('pet', a.id, area));
        }
    }
    const now = (Date.now() + clockOffset) / 1000;
    if (!visit || visit.landscape.permissions.water)
        for (const c of [...snapshot.crops, ...snapshot.orchard]) {
            if ((!visit && mine(snapshot, c)) || !helpable(c, now)) continue;
            const area = { x: c.x, z: c.z, width: 1, depth: 1 };
            offer('Water ' + cropName(c.kind).toLowerCase(), area, () => void lendHand('water', c.id, area));
        }
    return action;
}
