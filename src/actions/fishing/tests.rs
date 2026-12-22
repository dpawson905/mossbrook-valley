use super::*;
use crate::models::Layout;

#[laravel::test(app = crate::testing::create)]
fn a_bite_opens_at_the_exact_instant_and_closes_at_the_exclusive_deadline(app: laravel::Application) {
    let bite = "2026-07-01T00:00:07.867Z".parse::<Timestamp>().unwrap();
    for (first, duration) in [(true, 3_200_i64), (false, 2_300)] {
        let window = ReelWindow::new(bite, first);
        assert_eq!(window.until, bite.plus(duration.milliseconds()));
        for (offset, hooked, empty) in [
            (-1, Outcome::Waiting, Outcome::Waiting),
            (0, Outcome::Bite, Outcome::Miss),
            (duration - 1, Outcome::Bite, Outcome::Miss),
            (duration, Outcome::Miss, Outcome::Miss),
            (duration + 1, Outcome::Miss, Outcome::Miss),
        ] {
            app.travel_to(bite.plus(offset.milliseconds()));
            let now = laravel::now().timestamp();
            assert_eq!(window.outcome(now, true), hooked);
            assert_eq!(window.outcome(now, false), empty);
            let line = window.line(now, bite.minus(7.seconds()), true, ());
            assert_eq!(line.expired, offset >= duration);
            assert_eq!(line.bite_at_ms - line.cast_at_ms, 7_000);
            assert_eq!(line.reel_until_ms - line.bite_at_ms, duration);
        }
    }
}

fn bites(skill: &Skill, kind: FishKind, tile: Tile, time: &Clock, approach: Approach) -> usize {
    (0..100)
        .filter(|&roll| skill.bites(approach, kind, tile, time, roll))
        .count()
}

#[laravel::test(app = crate::testing::create)]
fn only_a_quiet_cast_is_guaranteed_until_the_first_kept_fish(app: laravel::Application) {
    crate::testing::sunny_start(&app);
    let time = Clock::read();
    let tile = Tile { x: 25, z: 74 };
    for (catches, quiet) in [(0, 100), (1, 82), (3, 82), (200, 82)] {
        let skill = Skill::new(catches);
        for (approach, expected) in [
            (Approach::Quiet, quiet),
            (Approach::Shadow, 62),
            (Approach::Spooked, 32),
        ] {
            for fish in SPECIES {
                let chance = if fish.kind.rare() && expected < 100 {
                    expected - 27 + usize::from(skill.rare_bonus)
                } else {
                    expected
                };
                assert_eq!(bites(&skill, fish.kind, tile, &time, approach), chance);
            }
        }
    }
}

#[laravel::test(app = crate::testing::create)]
fn every_level_adds_one_point_in_both_valley_habitats_and_keeps_all_species(app: laravel::Application) {
    let thresholds = [0, 3, 8, 16, 28, 45, 68, 98, 140, 200];
    for (index, catches) in thresholds.iter().copied().enumerate() {
        let next = thresholds.get(index + 1).copied();
        for total in [catches, next.map_or(i64::from(i32::MAX) * 7, |at| at - 1)] {
            let skill = Skill::new(total);
            assert_eq!(skill.level, index + 1);
            assert_eq!(skill.catches, total);
            assert_eq!(skill.next_at, next);
            assert_eq!(usize::from(skill.rare_bonus), index);
        }
        let skill = Skill::new(catches.max(1));
        for (at, rain) in [("2026-07-01T00:00:00Z", 0), ("2026-07-01T00:40:00Z", 6)] {
            app.travel_to(at.parse::<Timestamp>().unwrap());
            let time = Clock::read();
            for (tile, habitat, mouth) in [
                (Tile { x: 50, z: 95 }, Habitat::Ocean, 0),
                (Tile { x: 0, z: 35 }, Habitat::Creek, 5),
                (Tile { x: 111, z: 51 }, Habitat::Creek, 5),
                (Tile { x: 25, z: 74 }, Habitat::Creek, 0),
            ] {
                assert_eq!(Layout::Valley.terrain(true).fishing_habitat(tile, None), Some(habitat));
                for fish in SPECIES.iter().filter(|s| s.habitat == habitat) {
                    let expected = if fish.kind.rare() {
                        55 + rain + index + if fish.kind == FishKind::SnowKoi { 0 } else { mouth }
                    } else {
                        82
                    };
                    assert_eq!(bites(&skill, fish.kind, tile, &time, Approach::Quiet), expected);
                }
            }
        }
    }
}

#[laravel::test(app = crate::testing::create)]
fn koi_and_butterflyfish_odds_follow_rain_in_their_own_habitats(app: laravel::Application) {
    for (at, weather, normal, bend) in [
        ("2026-07-01T00:39:59Z", "cloudy", 55, 60),
        ("2026-07-01T00:40:00Z", "rain", 61, 66),
        ("2026-07-01T01:00:00Z", "cloudy", 55, 60),
        ("2027-01-01T01:00:00Z", "snow", 55, 60),
    ] {
        app.travel_to(at.parse::<Timestamp>().unwrap());
        let time = Clock::read();
        assert_eq!(time.weather().0, weather);
        let skill = Skill::new(1);
        assert_eq!(
            bites(
                &skill,
                FishKind::Butterflyfish,
                Tile { x: 111, z: 95 },
                &time,
                Approach::Quiet
            ),
            normal
        );
        for (tile, expected) in [
            (Tile { x: 8, z: 17 }, normal),
            (Tile { x: 0, z: 16 }, bend),
            (Tile { x: 23, z: 16 }, normal),
            (Tile { x: 38, z: 42 }, normal),
            (Tile { x: 53, z: 19 }, normal),
            (Tile { x: 107, z: 52 }, normal),
            (Tile { x: 108, z: 53 }, bend),
            (Tile { x: 111, z: 55 }, bend),
        ] {
            assert_eq!(
                Layout::Classic.terrain(false).fishing_habitat(tile, None),
                Some(Habitat::Creek)
            );
            assert_eq!(
                bites(&skill, FishKind::GoldenKoi, tile, &time, Approach::Quiet),
                expected
            );
        }
    }
}
