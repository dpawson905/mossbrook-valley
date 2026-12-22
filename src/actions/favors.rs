mod requests;

use laravel::db;
use laravel::model::update;
use laravel::prelude::Session;
use laravel::str::Uuid;
use laravel::validation::invalid;
use rand::seq::{IndexedRandom, IteratorRandom, SliceRandom};
use serde::Serialize;

use super::{clock::Clock, crafting::Ingredient, goals, growth::DAY, inventory, merchant};
use crate::models::{Favor, FavorRequest, Homestead, NeighborId, NeighborId::*, Parcel, User, VisitGrant};

#[derive(Serialize)]
pub struct Neighbor {
    id: NeighborId,
    name: &'static str,
    role: &'static str,
    roaming: bool,
    met: bool,
    request_line: &'static str,
    memory: Option<&'static str>,
    favor: FavorRequest,
}

const SUPPLIES: [&str; 4] = ["wood", "stone", "fiber", "berry"];
const EGGS_AND_FISH: [&str; 3] = ["egg", "brook_trout", "bluegill"];

impl Neighbor {
    fn new(saved: &Favor, now: i64, has_sold: bool) -> Self {
        let mut favor = saved.request.clone();
        let id = favor.neighbor;
        favor.available_at = favor.available_at.filter(|time| *time > now);
        Self {
            id,
            name: id.name(),
            role: match id {
                Rowan => "merchant",
                Bea => "baker",
                Finch => "naturalist",
                Kit => "farmhand",
            },
            roaming: id != Rowan,
            met: saved.met || favor.fulfilled > 0 || id == Kit || (id == Rowan && has_sold),
            request_line: id.request(&favor.input.kind).line,
            memory: saved.last_delivered.as_deref().map(|kind| id.request(kind).memory),
            favor,
        }
    }
}

impl NeighborId {
    fn present(self, home: &Homestead) -> bool {
        self != Kit || home.kit_hired_at.is_some()
    }

    pub fn name(self) -> &'static str {
        match self {
            Rowan => "Rowan",
            Bea => "Bea",
            Finch => "Finch",
            Kit => "Kit",
        }
    }

    fn issue(self, kind: &str, fulfilled: u32, available_at: Option<i64>) -> FavorRequest {
        let offer = self.request(kind);
        let parcel = |item: Ingredient| Parcel {
            kind: item.kind.into(),
            quantity: item.quantity,
        };
        FavorRequest {
            id: laravel::str::uuid(),
            neighbor: self,
            fulfilled,
            available_at,
            input: parcel(offer.input),
            coins: offer.coins,
            reward: parcel(offer.reward),
        }
    }

    fn first_favor(self) -> Favor {
        let openings = match self {
            Rowan => SUPPLIES,
            Bea => ["egg", "apple", "jam", "pumpkin"],
            Finch => ["sunflower", "lavender", "strawberry", "brook_trout"],
            Kit => ["turnip", "carrot", "milk", "bluegill"],
        };
        let first = openings.choose(&mut rand::rng()).expect("four opening requests");
        Favor {
            request: self.issue(first, 0, None),
            met: false,
            deck: self.start_with(first),
            last_delivered: None,
        }
    }

    fn shuffle(self) -> Vec<String> {
        let mut supplies = SUPPLIES;
        supplies.shuffle(&mut rand::rng());
        let quick = interleave(&supplies, EGGS_AND_FISH);
        let projects = self
            .requests()
            .iter()
            .map(|r| r.input.kind)
            .filter(|kind| !quick.contains(kind));
        interleave(&quick, projects).into_iter().map(String::from).collect()
    }

    fn start_with(self, first: &str) -> Vec<String> {
        let mut deck = self.shuffle();
        let start = deck.iter().position(|kind| kind == first).expect("known request");
        deck.rotate_left(start);
        deck
    }

    fn reshuffle(self, previous: &[String]) -> Vec<String> {
        let mut deck = self.shuffle();
        let last = previous.last().expect("completed deck");
        let quick = |kind: &str| SUPPLIES.contains(&kind) || EGGS_AND_FISH.contains(&kind);
        // Preserve one quick option in every pair and one supply in every four across the join.
        let gap = previous
            .iter()
            .rev()
            .take(3)
            .take_while(|kind| !SUPPLIES.contains(&kind.as_str()))
            .count();
        let start = (0..deck.len())
            .filter(|&index| {
                let first = &deck[index];
                first != last
                    && first != &previous[0]
                    && (quick(last) || quick(first))
                    && deck
                        .iter()
                        .cycle()
                        .skip(index)
                        .take(4 - gap)
                        .any(|kind| SUPPLIES.contains(&kind.as_str()))
            })
            .choose(&mut rand::rng())
            .expect("at least two supplies can open the next deck");
        deck.rotate_left(start);
        deck
    }
}

// Fill distinct gaps so even a long project is one free skip away from a quick favor.
fn interleave(base: &[&'static str], extras: impl IntoIterator<Item = &'static str>) -> Vec<&'static str> {
    let mut gaps: Vec<_> = extras.into_iter().map(Some).collect();
    assert!(gaps.len() <= base.len());
    gaps.resize(base.len(), None);
    gaps.shuffle(&mut rand::rng());
    base.iter()
        .zip(gaps)
        .flat_map(|(&kind, extra)| std::iter::once(kind).chain(extra))
        .collect()
}

impl Favor {
    fn advance(&mut self) {
        let id = self.request.neighbor;
        let current = self.request.input.kind.as_str();
        if self.deck.is_empty() {
            // An existing offer predating decks is the first card of its own cycle.
            self.deck = id.start_with(current);
        }
        let mut next = self.deck.iter().position(|kind| kind == current).expect("active card") + 1;
        if next == self.deck.len() {
            self.deck = id.reshuffle(&self.deck);
            next = 0;
        }
        self.request = id.issue(&self.deck[next], self.request.fulfilled, self.request.available_at);
    }
}

// Issue a persistent first request for each new acquaintance, including on older saves.
pub async fn neighbors(home: &mut Homestead, time: &Clock) -> laravel::Result<Vec<Neighbor>> {
    let now = time.now.as_second();
    let mut new = Vec::new();
    for id in [Rowan, Bea, Finch, Kit] {
        if !id.present(home) {
            continue;
        }
        if !home.favors.iter().any(|favor| favor.request.neighbor == id) {
            new.push(id.first_favor());
        }
    }
    if !new.is_empty() {
        let mut favors = home.favors.0.clone();
        favors.extend(new);
        update!(home { favors }).await?;
    }
    let has_sold = home.opening.as_ref().is_some_and(|opening| opening.has_sold);
    Ok(home
        .favors
        .iter()
        .filter(|saved| saved.request.neighbor.present(home))
        .map(|saved| Neighbor::new(saved, now, has_sold))
        .collect())
}

pub async fn meet(player: &User, session: &Session, neighbor: NeighborId) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut home = super::lock_home(player).await?;
        home.require_kit()?;
        if VisitGrant::current(player, session).await?.is_some() {
            laravel::abort!(403, "Return to your own homestead first.");
        }
        let mut favors = home.favors.0.clone();
        let Some(saved) = favors
            .iter_mut()
            .find(|saved| saved.request.neighbor == neighbor && neighbor.present(&home))
        else {
            invalid!(neighbor => "That neighbor isn't here right now.");
        };
        if neighbor == Rowan {
            merchant::require_open(Clock::read().now)?;
        }
        if !saved.met {
            saved.met = true;
            update!(home { favors }).await?;
        }
        Ok(())
    })
    .await
}

pub async fn respond(mut home: Homestead, id: Uuid, fulfill: bool) -> laravel::Result<String> {
    let mut favors = home.favors.0.clone();
    let Some(saved) = favors.iter_mut().find(|favor| favor.request.id == id) else {
        invalid!(id => "That request has changed. Check your neighbor's latest favor.");
    };
    let current = &mut saved.request;
    let now = Clock::read().now;
    if current.neighbor == Rowan {
        merchant::require_open(now)?;
    }
    let name = current.neighbor.name();
    let message = if fulfill {
        let now = now.as_second();
        if current.available_at.is_some_and(|time| time > now) {
            invalid!(id => "You've helped this neighbor today. Their next request will wait for you.");
        }
        inventory::debit(&home, &current.input.kind, current.input.quantity).await?;
        home.increment(Homestead::coins, current.coins).await?;
        inventory::credit(&home, &current.reward.kind, current.reward.quantity).await?;
        goals::record(&mut home, "favor").await?;
        goals::record(&mut home, "neighborly").await?;
        saved.last_delivered = Some(current.input.kind.clone());
        current.fulfilled += 1;
        current.available_at = Some((now.div_euclid(DAY) + 1) * DAY);
        format!(
            "{name} gave you {} coins and {} × {}.",
            current.coins,
            current.reward.quantity,
            current.reward.kind.replace('_', " ")
        )
    } else {
        format!("{name} has a different request for you.")
    };
    saved.advance();
    update!(home { favors }).await?;
    Ok(message)
}
