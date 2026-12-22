import type { PackedPiece } from '../api/types';
import { objectName, itemName, cropName } from './names';
import type { Animal, Crop, PlacedObject, PublicPlayer, Snapshot, Tile, VisitSnapshot } from '../api/types';

export interface Visit {
    home: Snapshot;
    landscape: VisitSnapshot;
    returnTo: Tile & { facing: number };
}
export function mine(snapshot: Pick<Snapshot, 'player'>, piece: { owner_id?: number | null }) {
    return piece.owner_id === undefined || piece.owner_id === snapshot.player.id;
}
export function ownerOf(snapshot: Snapshot, piece: { owner_id?: number | null }): PublicPlayer | undefined {
    return snapshot.community?.members.find((member) => member.player.id === piece.owner_id)?.player;
}

export function isFounder(snapshot: Snapshot) {
    return !snapshot.community || snapshot.community.role === 'founder';
}

export function myAnimals(snapshot: Snapshot) {
    return snapshot.animals.filter((animal) => mine(snapshot, animal));
}

// The canvas expects complete objects. Visitors only get the public projection.
// Keep the local wallet and bag, disable every editing capability at the scene boundary.
export function visitScene({ home, landscape: v }: Visit): Snapshot {
    const decoration = (p: VisitSnapshot['objects'][number]): PlacedObject => ({
        ...p,
        owner_id: p.owner_id === undefined ? v.host.id : p.owner_id,
        movable: false,
        removable: false,
        gather: null,
        refund: { wood: 0, stone: 0, fiber: 0, coins: 0 },
    });
    const crop = (c: VisitSnapshot['crops'][number]): Crop => ({
        ...c,
        owner_id: c.owner_id ?? v.host.id,
        water_due_at: null,
    });
    const animal = (a: VisitSnapshot['animals'][number]): Animal => ({
        ...a,
        owner_id: a.owner_id ?? v.host.id,
        mode: null,
        available: 0,
        next_drop_at: null,
    });
    return {
        ...home,
        server_time: v.server_time,
        social: { ...v.social, inbox: null, invite_code: null, latest_note_id: null },
        world: {
            ...v.world,
            code: 'visit/' + v.social.room,
            coins: home.world.coins,
            privacy: 'private',
            goals: [],
            unlocks: [],
        },
        player: { ...home.player, ...v.player },
        bin: v.bin,
        community: v.community,
        objects: v.objects.map(decoration),
        crops: v.crops.map(crop),
        orchard: v.orchard.map(crop),
        animals: v.animals.map(animal),
        crop_catalog: v.crop_catalog,
        opening: null,
        packed: undefined,
        interior: undefined,
        treasure: undefined,
        workshop: undefined,
        production: undefined,
        fishing: { ...home.fishing, cast: null, rod: false },
        neighbors: [],
        animal_catalog: [],
        build_catalog: [],
        cabin_upgrades: [],
        recipes: [],
        message: v.message,
    };
}

export function visitCode(text: string): string {
    const code = text.trim().split('#visit=').at(-1)?.trim() ?? '';
    return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(code) ? code : '';
}
export function moveToken(text: string): string {
    const token = text.trim().split('#move-in=').at(-1)?.trim() ?? '';
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : '';
}
export function personalView(snapshot: Snapshot): Snapshot {
    if (!snapshot.community || snapshot.community.members.length < 2) return snapshot;
    return {
        ...snapshot,
        objects: snapshot.objects.filter((o) => o.owner_id === null || mine(snapshot, o)),
        crops: snapshot.crops.filter((c) => mine(snapshot, c)),
        orchard: snapshot.orchard.filter((c) => mine(snapshot, c)),
        animals: myAnimals(snapshot),
    };
}

export function donationSite(snapshot: Snapshot) {
    if (!snapshot.bin || !snapshot.world.island) return null;
    const { x, z } = snapshot.world.visitor_spawn;
    const spot = { x: x + 1, z: z - 2, width: 1, depth: 1 };
    if (
        snapshot.objects.some((o) => o.x <= spot.x && spot.x < o.x + o.width && o.z <= spot.z && spot.z < o.z + o.depth)
    )
        return null;
    return spot;
}

export function cabinLevel(s: Snapshot, object: PlacedObject) {
    if (object.owner_id != null) {
        const member = s.community?.members.find((m) => m.player.id === object.owner_id);
        if (member) return member.cabin_level;
    }
    return s.world.cabin_level;
}

export function packedLabel(item: PackedPiece) {
    if (item.type === 'animal') return itemName(item.kind);
    if (item.crop) return objectName(item.kind) + ' · ' + cropName(item.crop);
    return objectName(item.kind);
}
export function sharedDefaults(snapshot: Snapshot): Snapshot {
    if (!snapshot.community || snapshot.community.members.length < 2) return snapshot;
    const field = (crop: Crop) => (mine(snapshot, crop) ? crop : { ...crop, water_due_at: null });
    return {
        ...snapshot,
        animals: snapshot.animals.map((a) =>
            mine(snapshot, a) ? a : { ...a, mode: null, available: 0, next_drop_at: null },
        ),
        crops: snapshot.crops.map(field),
        orchard: snapshot.orchard.map(field),
        objects: snapshot.objects.map((p) =>
            p.owner_id == null || mine(snapshot, p)
                ? p
                : {
                      ...p,
                      movable: false,
                      removable: false,
                      gather: null,
                      refund: { wood: 0, stone: 0, fiber: 0, coins: 0 },
                  },
        ),
    };
}
