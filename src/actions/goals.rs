use laravel::model::update;
use serde::Serialize;

use crate::models::{Goal, Homestead, ObjectKind};

pub fn starter() -> Vec<Goal> {
    [
        ("harvest", "Harvest four ripe crops", 4),
        ("plant", "Plant your first four seeds or saplings", 4),
        ("water", "Water four growing crops", 4),
        ("gather", "Gather three pieces of fallen timber", 3),
        ("lanterns", "Light three lanterns for dusk", 3),
        ("first_catch", "Reel in your first fish", 1),
        (
            "angler",
            "Discover all four creek fish to unlock the riverside gazebo",
            4,
        ),
        ("welcome", "Welcome a visitor to your homestead", 1),
        ("artisan", "Make an artisan good", 1),
        ("pet", "Adopt and name a cat or dog", 1),
        ("favor", "Help a neighbor with a favor", 1),
        ("keepsake", "Discover a keepsake in the Glen", 1),
    ]
    .into_iter()
    .map(|(key, label, target)| Goal {
        key: key.into(),
        label: label.into(),
        progress: 0,
        target,
    })
    .collect()
}

#[derive(Serialize)]
pub struct Progression {
    pub level: usize,
    completed_goals: usize,
    next_level_at: Option<usize>,
    remaining: usize,
}

impl Homestead {
    pub fn progression(&self) -> Progression {
        const THRESHOLDS: [usize; 5] = [0, 2, 5, 8, 11];
        let completed_goals = self.goals.iter().filter(|goal| goal.progress >= goal.target).count();
        let level = THRESHOLDS.partition_point(|&threshold| threshold <= completed_goals);
        let next_level_at = THRESHOLDS.get(level).copied();
        Progression {
            level,
            completed_goals,
            next_level_at,
            remaining: next_level_at.map_or(0, |target| target - completed_goals),
        }
    }
}

pub async fn include_new_goals(home: &mut Homestead) -> laravel::Result<()> {
    let mut goals = home.goals.0.clone();
    for goal in starter() {
        match goals.iter_mut().find(|existing| existing.key == goal.key) {
            Some(existing) if goal.key == "angler" => existing.label = goal.label,
            Some(_) => {}
            None => goals.push(goal),
        }
    }
    if goals != home.goals.0 {
        update!(home { goals }).await?;
    }
    Ok(())
}

pub async fn record(home: &mut Homestead, key: &str) -> laravel::Result<()> {
    add(home, key, 1).await
}

pub(super) async fn add(home: &mut Homestead, key: &str, amount: u32) -> laravel::Result<()> {
    let progress = home
        .goals
        .iter()
        .find(|goal| goal.key == key)
        .map_or(0, |goal| goal.progress);
    reach(home, key, progress.saturating_add(amount)).await
}

pub async fn reach(home: &mut Homestead, key: &str, count: u32) -> laravel::Result<()> {
    let mut goals = home.goals.0.clone();
    let goal = goals
        .iter_mut()
        .find(|goal| goal.key == key)
        .expect("registered homestead goal");
    if goal.progress < goal.target && count > goal.progress {
        goal.progress = count.min(goal.target);
        update!(home { goals }).await?;
    }
    Ok(())
}

pub async fn unlock(home: &mut Homestead, kind: ObjectKind) -> laravel::Result<()> {
    if !home.unlocks.contains(&kind) {
        let mut unlocks = home.unlocks.0.clone();
        unlocks.push(kind);
        update!(home { unlocks }).await?;
    }
    Ok(())
}
