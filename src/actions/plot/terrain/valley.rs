use std::collections::BTreeSet;

use super::{Geography, Landmarks, MAX_X, STRAND, Terrace, Tile, landmark};
use crate::actions::opening::sites::BEACH;
use crate::models::Layout;

pub(super) const MAP: Geography = Geography {
    layout: Layout::Valley,
    bends: &[
        (0, 35),
        (5, 39),
        (11, 43),
        (15, 43),
        (21, 47),
        (27, 49),
        (33, 49),
        (39, 53),
        (44, 53),
        (48, 53),
        (54, 50),
        (60, 50),
        (68, 46),
        (74, 47),
        (83, 41),
        (89, 39),
        (94, 39),
        (100, 42),
        (106, 48),
        (111, 50),
    ],
    branches: [LILYMERE, MOSSVEIL],
    main_bridges: &[12, 45, 90],
    side_bridges: &[(31, 63), (62, 34)],
    visitor_spawn: Tile { x: 46, z: 54 },
    merchant_sites: [Tile { x: 49, z: 57 }, Tile { x: 50, z: 57 }],
    terraces: &[
        Terrace::new(39, 6, 65, 16, 1),
        Terrace::new(74, 22, 30, 5, 1),
        Terrace::new(81, 9, 20, 13, 2),
        Terrace::new(87, 11, 11, 8, 3),
        Terrace::new(5, 7, 19, 14, 1),
        Terrace::new(5, 54, 12, 18, 1),
        Terrace::new(53, 66, 26, 16, 1),
        Terrace::new(59, 70, 14, 9, 2),
        Terrace::new(91, 56, 14, 10, 1),
    ],
};

pub(super) fn reserve_paths(reserved: &mut BTreeSet<Tile>) {
    // The bin sits on the north bank. Rowan and the market square are on the south.
    reserved.extend((44..=48).flat_map(|x| (49..=52).map(move |z| Tile { x, z })));
    reserved.extend((44..=51).flat_map(|x| (55..=60).map(move |z| Tile { x, z })));
    reserved.extend((26..=68).map(|x| Tile { x, z: 0 }));
    reserved.extend((8..=46).map(|z| Tile { x: MAX_X, z }));
    reserved.extend((28..=84).map(|z| Tile { x: 0, z }));
}

// x=26..27 at z=50 and x=68 at z=46 are already in the main channel.
const LILYMERE: &[(i16, i16, i16)] = &[
    (51, 26, 27),
    (52, 26, 28),
    (53, 27, 29),
    (54, 28, 30),
    (55, 29, 30),
    (56, 28, 30),
    (57, 28, 29),
    (58, 28, 30),
    (59, 29, 31),
    (60, 30, 32),
    (61, 31, 32),
    (62, 31, 32),
    (63, 31, 32),
    (64, 31, 32),
    (65, 31, 32),
    (66, 30, 32),
    (67, 29, 31),
    (68, 28, 30),
    (69, 26, 29),
    (70, 23, 30),
    (71, 21, 31),
    (72, 20, 31),
    (73, 19, 32),
    (74, 19, 32),
    (75, 19, 31),
    (76, 20, 31),
    (77, 21, 30),
    (78, 22, 28),
    (79, 24, 27),
];

const MOSSVEIL: &[(i16, i16, i16)] = &[
    (17, 53, 54),
    (18, 52, 55),
    (19, 52, 55),
    (20, 53, 55),
    (21, 53, 54),
    (22, 53, 54),
    (23, 52, 55),
    (24, 51, 55),
    (25, 52, 56),
    (26, 55, 57),
    (27, 56, 58),
    (28, 57, 59),
    (29, 58, 60),
    (30, 59, 61),
    (31, 60, 62),
    (32, 61, 63),
    (33, 62, 63),
    (34, 62, 63),
    (35, 62, 63),
    (36, 62, 63),
    (37, 62, 64),
    (38, 63, 65),
    (39, 64, 65),
    (40, 64, 66),
    (41, 65, 66),
    (42, 65, 67),
    (43, 66, 67),
    (44, 66, 68),
    (45, 66, 68),
    (46, 66, 67),
];

pub(super) const LANDMARKS: Landmarks = [
    landmark("home", "Willow Meadow", BEACH),
    landmark("bridge", "Market Bridge", Tile { x: 46, z: 56 }),
    landmark("grove", "Fernwood", Tile { x: 14, z: 17 }),
    landmark("ridge", "High Cairn", Tile { x: 92, z: 15 }),
    landmark("meadow", "Clover Meadow", Tile { x: 29, z: 30 }),
    landmark("bend", "Kingfisher Bend", Tile { x: 76, z: 43 }),
    landmark("orchard", "Hilltop Orchard", Tile { x: 96, z: 61 }),
    landmark("strand", "Shell Beach", STRAND),
    landmark("glen", "Fern Trail", Tile { x: 33, z: 0 }),
    landmark("pond", "Lilymere", Tile { x: 34, z: 74 }),
    landmark("falls", "Mossveil Falls", Tile { x: 57, z: 24 }),
];
