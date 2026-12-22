import type { Avatar, Look } from '../api/types';

export const hairstyles = {
    crop: 'Short',
    bob: 'Bob',
    tail: 'Ponytail',
    twins: 'Pigtails',
    long: 'Long pony',
    cap: 'Ball cap',
    waves: 'Waves',
} as const;
export const colors = {
    black: '#2b222a',
    umber: '#653322',
    auburn: '#ab4225',
    honey: '#efa43d',
    silver: '#ded4c6',
    coral: '#d95360',
    teal: '#117c80',
};
export const outfits = { trail: 'Hiker', dungarees: 'Overalls', sailor: 'Mariner', skater: 'Boardwalk' };
export const faces = { sunny: 'Sunny', bright: 'Bright', calm: 'Gentle' };
export const frames = { none: 'None', round: 'Round', square: 'Square' };
export const defaultLook: Look = {
    face: 'sunny',
    hair: 'waves',
    tone: 'umber',
    outfit: 'trail',
    glasses: 'none',
    beard: false,
};

export function defaultFor(avatar: Avatar): Look {
    return {
        ...defaultLook,
        tone: ['#885438', '#593526', '#b87952'].includes(avatar.skin.toLowerCase()) ? 'black' : 'umber',
    };
}
export const starters: Record<string, Look> = {
    Explorer: defaultLook,
    Skater: { ...defaultLook, hair: 'cap', outfit: 'skater', tone: 'black', face: 'calm' },
    Gardener: { ...defaultLook, hair: 'tail', outfit: 'dungarees', tone: 'auburn', face: 'bright' },
    Sailor: { ...defaultLook, hair: 'bob', outfit: 'sailor', tone: 'black', face: 'bright' },
    Ranger: { ...defaultLook, hair: 'crop', glasses: 'square', tone: 'black', beard: true },
    Artist: { ...defaultLook, hair: 'twins', outfit: 'skater', glasses: 'round', tone: 'honey', face: 'sunny' },
};
