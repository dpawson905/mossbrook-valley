export interface Tile {
    x: number;
    z: number;
}

export interface Avatar {
    coat: string;
    hat: string;
    skin: string;
}

export interface Look {
    face: 'sunny' | 'bright' | 'calm';
    hair: 'crop' | 'bob' | 'tail' | 'twins' | 'long' | 'cap' | 'waves';
    tone: 'black' | 'umber' | 'auburn' | 'honey' | 'silver' | 'coral' | 'teal';
    outfit: 'trail' | 'dungarees' | 'sailor' | 'skater';
    glasses: 'none' | 'round' | 'square';
    beard: boolean;
}

export type AvatarOptions = Record<keyof Avatar, string[]>;

export interface Cost {
    lumber?: number;
    wood: number;
    stone: number;
    fiber: number;
    coins: number;
}

export type BuildableKind =
    | 'workbench'
    | 'picnic_table'
    | 'hammock'
    | 'path'
    | 'fence'
    | 'bed'
    | 'lantern'
    | 'bench'
    | 'well'
    | 'coop'
    | 'greenhouse'
    | 'barn'
    | 'lumber_yard'
    | 'mini_golf'
    | 'campfire'
    | 'flowerpot'
    | 'trellis'
    | 'spring_blossom'
    | 'summer_parasol'
    | 'autumn_maple'
    | 'winter_wreath'
    | 'paper_lanterns'
    | 'riverside_gazebo'
    | 'wind_chime_arbor'
    | 'fir'
    | 'broadleaf'
    | 'shrub'
    | 'berry_bush';

export type ObjectKind =
    | BuildableKind
    | 'cabin'
    | 'wreck'
    | 'tent'
    | 'chest'
    | 'mailbox'
    | 'soil'
    | 'apple_tree'
    | 'fallen_timber'
    | 'stone'
    | 'weed';

/** Everything that grows on the calendar. Apples live in `orchard`, the rest in `crops`. */
export type CropKind =
    | 'radish'
    | 'basil'
    | 'lettuce'
    | 'lavender'
    | 'spinach'
    | 'turnip'
    | 'potato'
    | 'carrot'
    | 'sunflower'
    | 'strawberry'
    | 'tomato'
    | 'pepper'
    | 'pumpkin'
    | 'blueberry'
    | 'apple';

export type Weather = 'sunny' | 'cloudy' | 'rain' | 'snow';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface ItemQuantity {
    kind: string;
    quantity: number;
}

export interface Blueprint {
    /** A finished piece can go in the bag before it is placed. */
    portable?: boolean;
    required_level?: number;
    id: BuildableKind;
    name: string;
    width: number;
    depth: number;
    cost: Cost;
    required_cabin_level: number;
    /** Where the plan is earned, or null when it is available from the start. */
    unlock_source: 'merchant' | 'angler' | 'glen' | 'workbench' | null;
}

export interface CabinUpgrade {
    id: string;
    name: string;
    description: string;
    level: number;
    cost: Cost;
}

export type GoalKey =
    | 'harvest'
    | 'plant'
    | 'water'
    | 'gather'
    | 'lanterns'
    | 'first_catch'
    | 'angler'
    | 'welcome'
    | 'artisan'
    | 'pet'
    | 'favor'
    | 'keepsake'
    | 'bounty'
    | 'pantry'
    | 'neighborly'
    | 'species'
    | 'trailkeeper';

export interface Goal {
    /** One of `GoalKey`; left open so a newer server goal still lists. */
    key: string;
    label: string;
    progress: number;
    target: number;
}

export interface PlacedObject extends Tile {
    under_construction?: boolean;
    construction_started_at?: number | null;
    construction_ready_at?: number | null;
    owner_id?: number | null;
    id: number;
    kind: ObjectKind;
    width: number;
    depth: number;
    /** Quarter turns, 0..3. The cabin at rotation 0 faces +x. */
    rotation: number;
    /** Lanterns only: lit by hand, so it shines after dusk. */
    lit: boolean;
    movable: boolean;
    removable: boolean;
    /**
     * What gathering yields right now. Gathering clears wild things for good, except a berry bush,
     * which stays and fruits again; a resting bush has no yield until then.
     */
    gather: ItemQuantity | null;
    refund: Cost;
    /** Berry bushes only: when picked-over fruit is back, Unix seconds. Absent while in fruit. */
    berries_ready_at?: number;
}

/** All times are Unix seconds on the server clock. Crops never wilt: a ripe one waits indefinitely. */
export interface Crop extends Tile {
    starter?: boolean;
    growth?: GrowingTime;
    owner_id?: number | null;
    id: number;
    kind: CropKind;
    planted_at: number;
    ready_at: number;
    /** This cycle's one watering has been used, whether by the owner, by Kit or by a shower. */
    watered: boolean;
    /**
     * The watering came from rain: the first shower of a growing cycle counts as it. Sent to the
     * owner; absent from a visitor's view of someone else's farm.
     */
    rain_watered?: boolean;
    /** When Kit will water it, if hired and asked to. */
    water_due_at: number | null;
    visitor_boosted: boolean;
    ripe: boolean;
    /** Start of the current fruiting cycle after an earlier harvest. */
    regrowth_at: number | null;
}

export interface GrowingTime {
    duration_seconds: number;
    water_bonus_seconds: number;
    visitor_bonus_seconds: number;
    minimum_seconds: number;
}

export interface Plant extends GrowingTime {
    kind: CropKind;
    name: string;
    seed: string;
    seed_quantity: number;
    produce: string;
    yield_quantity: number;
    /** Time between harvests on a plant that stays after picking. */
    regrowth: GrowingTime | null;
}

export type AnimalKind = 'chicken' | 'goat' | 'cat' | 'dog' | 'cow';
export type PetMode = 'roam' | 'follow';

export interface Animal extends Tile {
    owner_id?: number | null;
    id: number;
    kind: AnimalKind;
    name: string;
    color: string;
    mode: PetMode | null;
    /** Produce waiting to be collected. */
    available: number;
    next_drop_at: number | null;
    petted_at: number | null;
}

export interface AnimalPlan {
    sale_price?: number | null;
    required_level?: number;
    kind: AnimalKind;
    price: number;
    colors: string[];
    modes: PetMode[];
    produce: string | null;
    interval_seconds: number | null;
    per_coop: number;
    per_barn: number;
    owned: number;
    capacity: number;
}

export type InventoryStack = ItemQuantity;

export interface Player {
    id: number;
    display_name: string;
    is_guest: boolean;
    /** Expiration in server seconds, absent for saved and grandfathered homes. */
    demo_expires_at?: number | null;
    new_home?: boolean;
    two_factor_enabled?: boolean;
    avatar: Avatar;
    look?: Look | null;
    can_invite?: boolean;
}

export type IslandRate = 1 | 4;
export type SaveSlot = 1 | 2 | 3;
export interface Rates {
    construction_rate: IslandRate;
    crop_rate: IslandRate;
    animal_rate: IslandRate;
}
export interface NewIsland extends Rates {
    name: string;
    slot: SaveSlot;
}
export interface SavedIsland extends NewIsland {
    code: string;
    selected: boolean;
    phase: Opening['phase'] | 'legacy';
    coins: number;
    level: number;
    cabin_level: number;
}
export interface Homesite extends Tile {
    id: string;
    name: string;
    description: string;
    entrance: Tile;
    chest: Tile;
    mailbox: Tile;
    bench: Tile;
    garden: Tile;
    wood: Tile;
}
export interface CampSurvey {
    separation: number;
    homes: Tile[];
    /** Legal top-left corners, encoded as [row, first column, last column]. */
    rows: [number, number, number][];
}
export type Geography = Pick<
    World,
    'layout' | 'width' | 'depth' | 'water' | 'side_water' | 'bridge' | 'terraces' | 'ocean_z'
>;
export interface Opening {
    /** Starter timing is only present while the household still has boosted plantings. */
    starter_radish_seconds?: number | null;
    starter_radishes_remaining?: number;
    harvest_rewards?: boolean;
    survey?: CampSurvey;
    character_pending?: boolean;
    phase: 'cinematic' | 'salvage' | 'camp' | 'workbench' | 'free' | 'building' | 'settled';
    cinematic_finished_at: number | null;
    salvaged_at: number | null;
    site: string | null;
    tutorial_complete: boolean;
    has_sold?: boolean;
    construction_started_at: number | null;
    construction_ready_at: number | null;
    construction_seconds: number;
    kit: string[];
    sites: Homesite[];
    wreck?: Tile & { width: number; depth: number };
    salvage?: Tile;
    cabin_cost: Cost;
}
export interface World extends Partial<Rates> {
    /** Ground cover removed by the island's households, row-major by tile. */
    cleared_brush?: number[];
    shoals?: Swimmer[];
    layout?: 'classic' | 'valley';
    slot?: number;
    code: string;
    name: string;
    width: number;
    depth: number;
    privacy: 'private' | 'code' | 'public';
    coins: number;
    cabin_level: number;
    /** Plans earned for good from the merchant, the creek or the Glen. */
    unlocks: ObjectKind[];
    goals: Goal[];
    weather: Weather;
    season: Season;
    festival?: 'lantern' | null;
    /** Unix seconds. */
    weather_changes_at: number;
    owner_spawn: Tile;
    starter_garden?: Tile | null;
    visitor_spawn: Tile;
    merchant_sites: Tile[];
    water: Tile[];
    bridge: Tile[];
    reserved: Tile[];
    /** The row the sea begins at, on maps that have a shore. Homesteads without one leave it out. */
    ocean_z?: number;
    /** The north, east and west beaches also support fishing. */
    island?: boolean;
    /** Additional channels, a spring and a swimming pond. Does not contain the main river. */
    side_water?: Tile[];
    /** Named places to visit, each with the tile a traveller arrives on. Older homesteads leave it out. */
    landmarks?: Landmark[];
    /** Raised ground, as absolute levels over areas with exclusive upper bounds. */
    terraces?: Terrace[];
}

export interface Landmark extends Tile {
    id: string;
    name: string;
}

export interface Terrace extends Tile {
    width: number;
    depth: number;
    height: number;
}

export interface Progression {
    level: number;
    completed_goals: number;
    next_level_at: number | null;
    remaining: number;
}

export interface Helper {
    name: string;
    required_level: number;
    price: number;
    hired_at: number | null;
    collect: boolean;
    water: boolean;
    water_delay_seconds: number;
    eggs: number;
    milk: number;
    watered: number;
}

export interface MerchantOffer {
    kind: string;
    name: string;
    category: string;
    buy: number | null;
    sell: number | null;
    unlock: ObjectKind | null;
    featured: boolean;
}

export interface MerchantHours {
    time_zone: string;
    /** Today and tomorrow on the island clock, as Unix seconds. */
    opens_at: number;
    closes_at: number;
    next_opens_at: number;
}

export interface Merchant {
    /** Absent on a snapshot from a server predating business hours. */
    hours?: MerchantHours;
    /** The rotation id to quote back when buying or selling. */
    id: number;
    name: string;
    starts_at: number;
    ends_at: number;
    offers: MerchantOffer[];
}

export type NeighborId = 'rowan' | 'bea' | 'finch' | 'kit';

export interface Favor {
    /** UUID. */
    id: string;
    neighbor: NeighborId;
    fulfilled: number;
    /** When the next favor opens after today's was fulfilled, or null when one is open now. */
    available_at: number | null;
    input: ItemQuantity;
    coins: number;
    reward: ItemQuantity;
}

export interface Neighbor {
    id: NeighborId;
    met?: boolean;
    name: string;
    role: string;
    roaming: boolean;
    /** How they ask for today's favor. */
    request_line: string;
    /** What they say about the last thing delivered, once there has been one. */
    memory: string | null;
    favor: Favor;
}

export type FishKind =
    | 'brook_trout'
    | 'bluegill'
    | 'perch'
    | 'golden_koi'
    | 'sea_bass'
    | 'red_snapper'
    | 'butterflyfish'
    | 'arctic_char'
    | 'snow_koi'
    | 'cod';

/** The south beach is represented by its first water row. Other coasts use a dry edge tile. */
export interface FishingSpot extends Tile {
    /** Position on the water in hundredths of a tile. Absent on older casts. */
    aim_x?: number;
    aim_z?: number;
    shore?: 'north' | 'east' | 'west';
}
/** A resident fish's home waters. Availability follows the island's wall clock. */
export interface Swimmer extends FishingSpot {
    id: number;
    kind: FishKind;
    length_cm: number;
    returns_at?: number | null;
    busy?: boolean;
}
export type Approach = 'spooked' | 'shadow' | 'quiet';
export type LineOutcome = 'waiting' | 'bite' | 'miss';
/** Public float animation, shared only while a neighbor is fishing. */
export interface VisibleLine extends FishingSpot {
    /** Zero is an empty cast. Older saved lines have no swimmer id. */
    swimmer_id?: number;
    approach?: Approach;
    outcome?: LineOutcome;
    cast_at: number;
    bite_at: number;
    cast_at_ms?: number;
    bite_at_ms?: number;
    reel_until_ms?: number;
    expired?: boolean;
}

export interface FishingCast extends VisibleLine {
    /** Private UUID for reeling in or putting the line away. */
    id: string;
}

export interface FishingSkill {
    level: number;
    catches: number;
    next_at: number | null;
    rare_bonus: number;
}
export interface Fishing {
    server_time_ms?: number;
    skill?: FishingSkill;
    rod: boolean;
    cast: FishingCast | null;
    journal: {
        kind: FishKind;
        name: string;
        habitat?: 'ocean' | 'creek';
        season?: 'winter' | null;
        caught: number;
        best_cm: number;
    }[];
    latest_catch: { kind: FishKind; length_cm: number; caught_at: number } | null;
    hint: string;
    reward: ObjectKind;
}

export interface Recipe {
    kind: string;
    name: string;
    ingredients: ItemQuantity[];
}

export type GlenSiteId = 'hollow_log' | 'quartz_ledge' | 'pine_bough' | 'wildflowers';
export type GlenSymbol = 'leaf' | 'moon' | 'ripple' | 'sun';

export interface GlenSite extends Tile {
    site: GlenSiteId;
    found_at: number | null;
    /** Revealed once the keepsake has been collected. */
    find: { kind: string; name: string; order: number; symbol: GlenSymbol; reward: ItemQuantity } | null;
}

export interface GlenBundle extends Tile {
    site: 'bundle';
    day: number;
    changes_at: number;
    collected_at: number | null;
    items: ItemQuantity[];
}

export interface GlenStones extends Tile {
    symbols: GlenSymbol[];
    hint: string;
    ready: boolean;
    solved_at: number | null;
    reward: ObjectKind;
}

export interface Glen {
    width: number;
    depth: number;
    sites: GlenSite[];
    bundle: GlenBundle;
    stones: GlenStones;
}

/** Presence and private updates for this island. */
export interface Social {
    room: string;
    channel: string;
    inbox: string | null;
    invite_code: string | null;
    latest_note_id: number | null;
}

/** Another registered player as chat sees them. Never carries their island or any account detail. */
export interface ChatPerson {
    id: number;
    display_name: string;
    online: boolean;
}

export interface ChatGroup {
    id: number;
    name: string;
    owner_id: number;
    /** Everyone in the group, including the viewer. */
    members: ChatPerson[];
}

/** Who a message is for. Every send names exactly one, and nothing ever widens it. */
export type ChatAudience =
    | { kind: 'island' }
    | { kind: 'individual'; player_id: number }
    | { kind: 'group'; group_id: number };

export interface ChatMessage {
    id: number;
    kind: ChatAudience['kind'];
    sender_id: number;
    display_name: string;
    /** The other side of a one-to-one conversation, whoever sent the message. */
    player_id: number | null;
    group_id: number | null;
    body: string;
    at_ms: number;
}

export interface ChatState {
    /** The viewer's own friend code. */
    code: string;
    here: ChatPerson[];
    friends: ChatPerson[];
    incoming: ChatPerson[];
    outgoing: ChatPerson[];
    groups: ChatGroup[];
    /** Oldest first. */
    messages: ChatMessage[];
}

export type FindKind = 'shell' | 'sea_glass' | 'pearl' | 'doubloon' | 'tide_chest' | 'trail_cache';
export interface DigSite extends Tile {
    area: 'trail' | 'beach';
    landmark: string | null;
    collected: boolean;
}
export interface TreasureFind extends Tile {
    kind: FindKind;
    found_at: number;
    coins: number;
    item: ItemQuantity | null;
}
export interface Treasure {
    day: number;
    changes_at: number;
    spots: DigSite[];
    collection: {
        kind: FindKind;
        name: string;
        count: number;
        first_found_at: number | null;
        last_found_at: number | null;
    }[];
    total: number;
    latest_find: TreasureFind | null;
}

export type FurnitureKind =
    | 'bed'
    | 'table'
    | 'chair'
    | 'fern'
    | 'rug'
    | 'lamp'
    | 'bookcase'
    | 'armchair'
    | 'desk'
    | 'sofa'
    | 'aquarium'
    | 'clock'
    | 'piano'
    | 'easel'
    | 'basket'
    | 'bear';

export interface FurniturePlan {
    id: FurnitureKind;
    name: string;
    width: number;
    depth: number;
    coins: number;
    required_cabin_level: number;
    required_level: number;
    required_goal: string | null;
    floor: boolean;
    unlocked: boolean;
}
export interface Furniture {
    id: string;
    kind: FurnitureKind;
    x: number | null;
    z: number | null;
    rotation: number;
}
export interface Interior {
    width: number;
    depth: number;
    entrance: Tile;
    fireplace: Tile[];
    reserved: Tile[];
    limit: number;
    catalog: FurniturePlan[];
    revision: number;
    pieces: Furniture[];
}
export interface FurniturePosition extends Tile {
    rotation: number;
    revision: number;
}
export type GearKind = 'satchel' | 'wide_can' | 'sickle';
export type FieldGear = Exclude<GearKind, 'satchel'>;
export interface WorkshopRecipe {
    id: GearKind;
    name: string;
    cost: Cost;
    owned: boolean;
    available: boolean;
}
export interface Storage {
    slots: number;
    used: number;
    stack_size: number;
    chest: InventoryStack[];
}
export interface Workshop {
    has_workbench: boolean;
    recipes: WorkshopRecipe[];
}
export type PublicPlayer = Pick<Player, 'id' | 'display_name' | 'avatar' | 'look'>;
export type SharedIsland = Omit<SavedIsland, 'slot'> & { slot: number; founder: PublicPlayer; site: string };
export interface Household {
    player: PublicPlayer;
    site: string | null;
    cabin_level: number;
    building: boolean;
    cabin_started_at?: number;
    cabin_ready_at?: number;
    entrance: Tile;
    yard: (Tile & { width: number; depth: number }) | null;
}
export interface Community {
    role: 'founder' | 'resident' | 'visitor';
    founder_id: number;
    members: Household[];
}
export interface Bin {
    revision: number;
    items: ItemQuantity[];
}
export interface Donation extends ItemQuantity {
    room: string;
    revision: number;
    direction: 'give' | 'take';
    expected: number;
}
export interface Receipt {
    message: string;
    bin: Bin;
    inventory: InventoryStack[];
    storage: Storage;
}
export interface PackedPiece extends Tile {
    construction_ready_at?: number | null;
    type: 'object' | 'animal';
    id: number;
    kind: ObjectKind | AnimalKind;
    width: number;
    depth: number;
    rotation: number;
    crop?: CropKind | null;
}
export interface MovePreview extends Rates {
    survey?: CampSurvey;
    landscape?: Geography;
    name: string;
    founder: PublicPlayer;
    returning: boolean;
    sites: Homesite[];
    expires_at: number;
}
export interface PageData {
    page: number;
    has_more: boolean;
}
export interface Postcard {
    room: string;
    name: string;
    owner: PublicPlayer;
    season: Season;
    cabin_level: number;
    crops: number;
    trees: number;
    animals: number;
}
export interface Note {
    id: number;
    author: PublicPlayer;
    created_at: number;
    message: string;
}
export type Gesture = 'wave' | 'heart' | 'clap';
export interface Pose extends Tile {
    holding_line?: boolean;
    resting_on?: number;
    yaw: number;
    moving: boolean;
}
export type VisitKey = { room: string } | { code: string };
type SharedObject = Pick<
    PlacedObject,
    | 'under_construction'
    | 'construction_started_at'
    | 'construction_ready_at'
    | 'owner_id'
    | 'kind'
    | 'width'
    | 'depth'
    | 'x'
    | 'z'
    | 'rotation'
    | 'lit'
    | 'id'
>;
export interface VisitSnapshot {
    server_time: number;
    message?: string;
    player: Player;
    host: PublicPlayer;
    social: Pick<Social, 'channel' | 'room'>;
    world: Omit<World, 'coins' | 'goals' | 'unlocks' | 'code' | 'privacy'>;
    permissions: Record<'water' | 'pet' | 'note' | 'emote' | 'fish' | 'build' | 'harvest' | 'collect', boolean>;
    objects: SharedObject[];
    crops: Omit<Crop, 'water_due_at'>[];
    orchard: Omit<Crop, 'water_due_at'>[];
    crop_catalog: Plant[];
    animals: Omit<Animal, 'mode' | 'available' | 'next_drop_at'>[];
    community?: Community;
    bin?: Bin;
}
export interface MillingBatch {
    quantity: number;
    started_at: number;
    ready_at: number;
    ready: boolean;
}
export interface LumberYard {
    id: number;
    revision: number;
    batch: MillingBatch | null;
}
export interface Production {
    wood_per_lumber: number;
    seconds_per_lumber: number;
    max_batch: number;
    barn_seconds: number;
    yards: LumberYard[];
}

export interface Snapshot {
    /** The latest reversible edit to this household's own plot. */
    undo?: { id: number; label: string; expires_at: number; object_id?: number };
    /** Harvested by this household. Unreported historical harvests cannot be inferred from bag stock. */
    harvested_crops?: Partial<Record<CropKind, number>>;
    fishing_miss?: boolean;
    production?: Production;
    community?: Community;
    bin?: Bin;
    packed?: PackedPiece[];
    opening?: Opening | null;
    island_count?: number;
    shared_count?: number;
    storage?: Storage;
    workshop?: Workshop;
    /** Private to the player. Absent while visiting someone else's island. */
    interior?: Interior;
    treasure?: Treasure;
    /** Unix seconds. */
    server_time: number;
    /** Player feedback for the action that produced this snapshot. */
    message?: string;
    player: Player;
    social?: Social;
    world: World;
    progression: Progression;
    helper: Helper;
    glen: Glen;
    build_catalog: Blueprint[];
    cabin_upgrades: CabinUpgrade[];
    objects: PlacedObject[];
    crops: Crop[];
    /** Apple trees, matched to `apple_tree` objects by tile. */
    orchard: Crop[];
    crop_catalog: Plant[];
    merchant: Merchant;
    neighbors: Neighbor[];
    fishing: Fishing;
    mini_golf?: { rounds: number; best: [number, number, number] | null };
    recipes: Recipe[];
    animals: Animal[];
    animal_catalog: AnimalPlan[];
    inventory: InventoryStack[];
}

export interface PlaceInput {
    kind: BuildableKind;
    x: number;
    z: number;
    rotation: number;
}

export interface RelocateInput {
    id: number;
    x: number;
    z: number;
    rotation: number;
}

/** Moves one growing crop with its bed or soil, or a whole apple tree, to an open tile. */
export interface TransplantInput extends Tile {
    /** The crop's id. */
    id: number;
    /** Where the crop stands now, so a stale view is refused instead of moving the wrong thing. */
    from_x: number;
    from_z: number;
}

export interface PlantInput extends Tile {
    kind: CropKind;
    /** Prepare open grass in the same step. */
    till?: boolean;
}

export interface AdoptInput {
    kind: AnimalKind;
    name: string;
    color?: string;
    mode?: PetMode;
}

export interface TradeInput {
    rotation_id: number;
    kind: string;
    quantity: number;
}

export interface ProfileInput {
    display_name?: string;
    farm_name?: string;
    avatar?: Avatar;
    look?: Look;
}

export interface AccountLink {
    id: number;
    created_at: number;
    expires_at: number;
    used_at: number | null;
    revoked_at: number | null;
}
export interface LinkPage {
    invitations: AccountLink[];
    page: number;
    has_more: boolean;
}
export interface Credentials {
    email: string;
    password: string;
    code?: string;
}

export type SessionHome = Snapshot | { waiting_player: PublicPlayer };
export type LoginChallenge = { challenge: 'authenticator' };

export interface Registration extends Credentials {
    invitation?: string;
    name: string;
}

export interface SessionStatus {
    visit_room?: string | null;
    invite_required?: boolean;
    authenticated: boolean;
    server_time: number;
    demo_expired: boolean;
}
