use crate::models::{ObjectKind, ObjectKind::*};

use super::Site;

// The forward migration and new farms share these sites. Never refill a missing wild tree.
pub(crate) struct TreeMove {
    pub kind: ObjectKind,
    pub from_x: i16,
    pub from_z: i16,
    pub x: i16,
    pub z: i16,
}

const fn transfer(kind: ObjectKind, (from_x, from_z): (i16, i16), (x, z): (i16, i16)) -> TreeMove {
    TreeMove {
        kind,
        from_x,
        from_z,
        x,
        z,
    }
}

pub(crate) const MOVES: [TreeMove; 10] = [
    transfer(Fir, (2, 2), (76, 8)),
    transfer(Fir, (1, 10), (85, 12)),
    transfer(Fir, (3, 13), (95, 17)),
    transfer(Fir, (22, 14), (100, 7)),
    transfer(Fir, (7, 22), (79, 23)),
    transfer(Broadleaf, (5, 1), (34, 11)),
    transfer(Broadleaf, (12, 2), (38, 5)),
    transfer(Broadleaf, (20, 2), (46, 4)),
    transfer(Broadleaf, (5, 20), (49, 13)),
    transfer(Broadleaf, (22, 20), (40, 19)),
];

pub(crate) fn additions() -> Vec<Site> {
    let groups: &[(ObjectKind, &[(i16, i16)])] = &[
        // Guava Grove and the northern fields
        (
            Broadleaf,
            &[(28, 11), (29, 5), (46, 18), (53, 7), (57, 16), (60, 5), (63, 23)],
        ),
        (
            BerryBush,
            &[(31, 10), (36, 7), (38, 16), (42, 6), (47, 10), (51, 16), (60, 19)],
        ),
        (Shrub, &[(31, 3), (43, 17), (51, 5), (61, 15)]),
        (FallenTimber, &[(32, 6), (52, 13)]),
        (Stone, &[(44, 3), (55, 15), (63, 8)]),
        (Weed, &[(30, 12), (38, 20), (43, 8), (57, 10), (64, 18)]),
        // Sunbird Heights
        (Fir, &[(68, 3), (69, 26), (70, 14), (77, 31), (78, 16), (87, 5)]),
        (Fir, &[(88, 23), (93, 11), (99, 24), (99, 34), (102, 15), (109, 20)]),
        (Broadleaf, &[(107, 34)]),
        (Shrub, &[(68, 12), (76, 21), (92, 24), (101, 12)]),
        (
            FallenTimber,
            &[(68, 28), (74, 6), (79, 18), (85, 17), (89, 32), (100, 21)],
        ),
        (
            Stone,
            &[
                (69, 31),
                (76, 11),
                (84, 6),
                (93, 16),
                (94, 22),
                (97, 36),
                (101, 10),
                (106, 29),
            ],
        ),
        (Weed, &[(83, 18), (95, 33), (99, 5), (109, 24)]),
        // Hibiscus Meadow and the western bank
        (Fir, &[(10, 49), (19, 46), (24, 51)]),
        (
            Broadleaf,
            &[
                (5, 31),
                (5, 41),
                (12, 28),
                (14, 37),
                (18, 32),
                (33, 51),
                (34, 44),
                (38, 35),
            ],
        ),
        (BerryBush, &[(16, 30), (29, 37), (29, 49)]),
        (Shrub, &[(9, 35), (21, 44)]),
        (FallenTimber, &[(5, 29), (6, 47), (15, 40), (16, 50), (20, 32)]),
        (Stone, &[(4, 38), (22, 48), (23, 33), (31, 34)]),
        (Weed, &[(8, 32), (12, 41), (22, 35), (32, 46), (40, 37)]),
        // The low hills around Fern Gate
        (Fir, &[(7, 68), (10, 58), (17, 61), (22, 71), (26, 58), (27, 78)]),
        (Broadleaf, &[(5, 78), (13, 81), (20, 80), (37, 63), (40, 80), (41, 56)]),
        (BerryBush, &[(6, 75), (9, 62), (19, 76)]),
        (Shrub, &[(10, 78), (16, 57), (37, 55)]),
        (FallenTimber, &[(18, 69), (25, 60), (29, 70), (35, 66), (42, 80)]),
        (Stone, &[(12, 57), (20, 59), (23, 74), (32, 60), (42, 70)]),
        (Weed, &[(4, 65), (8, 71), (14, 62), (18, 81), (25, 76), (40, 69)]),
        // Kingfisher Bend and the southern fields
        (Fir, &[(51, 38), (58, 44), (61, 51)]),
        (Broadleaf, &[(44, 40), (45, 72), (52, 58), (53, 68), (58, 74), (66, 65)]),
        (Broadleaf, &[(66, 78), (72, 60), (73, 72), (78, 55), (79, 79)]),
        (BerryBush, &[(56, 57), (70, 67)]),
        (Shrub, &[(45, 57), (47, 73), (61, 74)]),
        (FallenTimber, &[(47, 45), (55, 51), (68, 61), (76, 74)]),
        (Stone, &[(50, 36), (57, 63), (64, 80), (74, 58)]),
        (Weed, &[(45, 44), (46, 53), (53, 42), (64, 63), (72, 77)]),
        // Sunset Orchard
        (Broadleaf, &[(85, 57), (89, 79), (101, 80)]),
        (
            AppleTree,
            &[(86, 65), (87, 72), (94, 61), (96, 74), (101, 65), (103, 71)],
        ),
        (BerryBush, &[(91, 64), (99, 73)]),
        (Shrub, &[(83, 67), (104, 67)]),
        (FallenTimber, &[(97, 61)]),
        (Stone, &[(92, 76), (107, 69)]),
        (Weed, &[(84, 73), (98, 68), (105, 75)]),
        // Shell Beach
        (Broadleaf, &[(3, 88), (12, 86), (21, 90), (29, 87), (39, 89), (48, 86)]),
        (
            Broadleaf,
            &[(55, 89), (67, 87), (76, 90), (86, 86), (97, 88), (107, 90)],
        ),
    ];
    groups
        .iter()
        .flat_map(|&(kind, sites)| sites.iter().map(move |&(x, z)| Site::new(kind, x, z)))
        .collect()
}
