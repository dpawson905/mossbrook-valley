import { describe, it, expect } from 'vite-plus/test';
import type { VisitSnapshot, Snapshot } from '../api/types';
import { starterSnapshot } from '../testing/starter';
import {
    mine,
    ownerOf,
    personalView,
    visitScene,
    sharedDefaults,
    visitCode,
    moveToken,
    donationSite,
} from './community';
import { buildOccupancy, isWalkable } from './grid';
import { coopsOf, nestOf } from './henhouse';
import { primaryAction } from './fieldwork';
import { helpable } from '../state/neighborHelp';
import { buildingProjects, cabinProject, cabinStage } from './production';
import { nextDeadline } from './calendar';

function shared(): Snapshot {
    const base = starterSnapshot();
    const other = { ...base.player, id: 98, display_name: 'Darcy' };
    const members = [base.player, other].map((player) => ({
        player,
        entrance: { x: 12, z: 16 },
        site: null,
        building: false,
        cabin_level: 1,
        yard: null,
    }));
    return {
        ...base,
        community: { role: 'founder', founder_id: base.player.id, members },
        objects: base.objects.map((o) => ({ ...o, owner_id: o.kind === 'coop' ? other.id : base.player.id })),
        animals: base.animals.map((a, i) => ({ ...a, owner_id: i === 0 ? other.id : base.player.id })),
        crops: base.crops.map((c) => ({ ...c, owner_id: other.id })),
        bin: { revision: 7, items: [{ kind: 'wood', quantity: 4 }] },
    };
}

describe('island households', () => {
    it('shows all three stages at the right neighbor’s tent while keeping their countdown private', () => {
        const s = shared();
        const neighbor = s.community!.members[1];
        const end = s.server_time + 1;
        const start = end - 18_000;
        const tent = { ...s.objects[0], owner_id: neighbor.player.id, kind: 'tent' as const };
        s.objects = [tent];
        neighbor.building = true;
        neighbor.cabin_level = 0;
        // An older snapshot may only have the building flag.
        expect(cabinProject(s, tent)).toBeNull();
        neighbor.cabin_started_at = start;
        neighbor.cabin_ready_at = end;
        expect(cabinProject(s, tent)).toEqual({ start, end });
        expect(cabinProject(s, { ...tent, owner_id: s.player.id })).toBeNull();
        expect(cabinProject(s, { ...tent, kind: 'cabin' })).toBeNull();
        expect(buildingProjects(s)).toEqual([]);
        expect(nextDeadline(s)).toBe(end);
        expect([0, 5999, 6000, 11999, 12000, 18000].map((t) => cabinStage(start, end, start + t))).toEqual([
            0, 0, 1, 1, 2, 2,
        ]);
        neighbor.building = false;
        expect(cabinProject(s, tent)).toBeNull();
    });
    it('keeps the full landscape while personal prompts count one household', () => {
        const s = sharedDefaults(shared());
        const records = personalView(s);
        expect(records.animals).toHaveLength(1);
        expect(s.animals).toHaveLength(2);
        expect(s.animals[0].available).toBe(0);
        expect(s.animals[0].next_drop_at).toBeNull();
        expect(coopsOf(s)).toEqual([]);
        expect(ownerOf(s, s.animals[0])?.display_name).toBe('Darcy');
        expect(nestOf(s, s.server_time).hens).toBe(1);
        expect(mine(s, s.animals[1])).toBe(true);
        expect(records.crops).toHaveLength(0);
    });
    it('keeps a second household’s ready harvest out of the jobs offered to a resident', () => {
        const s = shared();
        const crop = { ...s.crops[0], ripe: true };
        s.crops = [crop];
        expect(
            primaryAction(
                { snapshot: s, occupancy: buildOccupancy(s), tool: 'gather', planting: null, now: s.server_time },
                { type: 'crop', id: crop.id },
            ),
        ).toBeNull();
        expect(helpable(crop, s.server_time)).toBe(false);
        const young = { ...crop, ripe: false, visitor_boosted: false, ready_at: s.server_time + 60 };
        expect(helpable(young, s.server_time)).toBe(true);
        expect(helpable({ ...young, visitor_boosted: true }, s.server_time)).toBe(false);
        expect(helpable(young, young.ready_at)).toBe(false);
    });
    it('turns off all home editing and gathering during a visit and keeps the local wallet', () => {
        const home = shared();
        const { player, server_time, world, objects, crops, orchard, animals, crop_catalog } = starterSnapshot();
        const host = { ...player, id: 782 };
        const landscape: VisitSnapshot = {
            player: home.player,
            host,
            world,
            server_time,
            community: {
                role: 'visitor',
                founder_id: host.id,
                members: [
                    {
                        ...home.community!.members[0],
                        player: host,
                        building: true,
                        cabin_level: 0,
                        cabin_started_at: server_time - 3000,
                        cabin_ready_at: server_time + 15000,
                    },
                ],
            },
            objects: [{ ...objects[0], kind: 'tent', owner_id: host.id }, ...objects.slice(1)],
            crops,
            orchard,
            animals,
            crop_catalog,
            social: { room: 'other', channel: 'homestead.other' },
            permissions: {
                water: true,
                pet: true,
                note: true,
                emote: true,
                fish: false,
                build: false,
                collect: false,
                harvest: false,
            },
        };
        const scene = visitScene({ home, landscape, returnTo: { x: 9, z: 9, facing: 0 } });
        expect(cabinProject(scene, scene.objects[0])).toEqual({ start: server_time - 3000, end: server_time + 15000 });
        expect(buildingProjects(scene)).toHaveLength(0);
        expect(scene.world.code).not.toBe(home.world.code);
        expect(scene.world.coins).toBe(home.world.coins);
        expect(scene.inventory).toBe(home.inventory);
        expect(scene.social?.inbox).toBeNull();
        expect(scene.treasure).toBeUndefined();
        expect(scene.fishing.rod).toBe(false);
        expect(scene.objects.some((o) => o.movable || o.removable || o.gather)).toBe(false);
        expect(scene.animals.every((a) => a.next_drop_at === null && a.available === 0)).toBe(true);
        expect(scene.crops.every((c) => !mine(scene, c))).toBe(true);
        expect(home.objects.some((o) => o.gather)).toBe(true);
    });
    it('uses reserved ground at the bridge for donations and keeps it out of walking routes', () => {
        const s = shared();
        s.world = { ...s.world, island: true };
        s.objects = [];
        const site = donationSite(s)!;
        expect(isWalkable(buildOccupancy(s), site.x, site.z)).toBe(false);
        s.bin = undefined;
        expect(donationSite(s)).toBeNull();
    });
    it('distinguishes visit links from move-in and registration invitations', () => {
        const visit = '9aa12831-9e38-4af1-8996-10eee094e1f7';
        const token = 'a'.repeat(43);
        expect(visitCode('https://valley.test/#visit=' + visit)).toBe(visit);
        expect(visitCode(visit)).toBe(visit);
        expect(moveToken('#move-in=' + token)).toBe(token);
        expect(moveToken('#register=' + token)).toBe('');
        expect(moveToken(visit)).toBe('');
        expect(visitCode(token)).toBe('');
        expect(visitCode(visit + '?continue=elsewhere')).toBe('');
    });
});
