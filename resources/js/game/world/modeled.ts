import type { ObjectKind } from '../api/types';

/**
 * Placed kinds this build can draw. The Build menu only offers plans from this list, so a plan the
 * server already knows never appears as an invisible object. Kept free of scene imports so the
 * menu does not pull the 3D bundle in with it; a test holds it in step with the model library.
 */
export const MODELED_KINDS: ReadonlySet<ObjectKind> = new Set<ObjectKind>([
    'workbench',
    'picnic_table',
    'hammock',
    'cabin',
    'mailbox',
    'path',
    'campfire',
    'bench',
    'lantern',
    'fence',
    'coop',
    'bed',
    'soil',
    'well',
    'greenhouse',
    'barn',
    'lumber_yard',
    'flowerpot',
    'trellis',
    'spring_blossom',
    'summer_parasol',
    'autumn_maple',
    'winter_wreath',
    'paper_lanterns',
    'riverside_gazebo',
    'wind_chime_arbor',
    'apple_tree',
    'fir',
    'broadleaf',
    'shrub',
    'berry_bush',
    'fallen_timber',
    'stone',
    'weed',
]);

export function isModeled(kind: string): boolean {
    return (MODELED_KINDS as ReadonlySet<string>).has(kind);
}
