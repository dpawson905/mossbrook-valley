use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

use super::JsonInteger;
use crate::actions::chat::{Action, Audience, ChatState};
use crate::models::{User, UserPolicy};

#[laravel::input]
#[validate(authorize(UserPolicy::chat))]
#[serde(deny_unknown_fields)]
pub struct Room {
    #[validate(required)]
    room: Uuid,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Room>,
) -> laravel::Result<Json<ChatState>> {
    Ok(Json(Action::Sync.apply(&player, input.room).await?))
}

// Check the original JSON too. TrimStrings removes even newlines and NULs at the edges.
fn original<T: DeserializeOwned>(request: &Request) -> laravel::Result<T> {
    serde_json::from_slice(request.content().or_abort(400)?).map_err(|_| laravel::abort(422))
}

fn line_break_or_control(c: char) -> bool {
    c.is_control() || matches!(c, '\u{2028}' | '\u{2029}')
}

pub mod messages {
    use super::*;

    #[derive(Deserialize, Serialize, Enum)]
    #[serde(rename_all = "snake_case")]
    enum Kind {
        Island,
        Individual,
        Group,
    }

    #[laravel::input]
    #[validate(authorize(UserPolicy::chat))]
    #[serde(deny_unknown_fields)]
    pub struct NewMessage {
        #[validate(required)]
        room: Uuid,
        #[validate(required)]
        kind: Kind,
        // A zero-width joiner is allowed only between emoji, including skin tones and variant selectors.
        #[validate(
            required,
            max_length(280),
            regex(
                r"(?x)^(?:
                [^<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]
                | (?:\p{Extended_Pictographic}[\p{Emoji_Modifier}\u{FE0F}]?\u{200D})+\p{Extended_Pictographic}
            )+$"
            )
        )]
        body: String,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        player_id: Sometimes<u64>,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        group_id: Sometimes<u64>,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        input: ValidRequest<NewMessage>,
    ) -> laravel::Result<Json<ChatState>> {
        let (input, request) = input.into_parts();
        if original::<NewMessage>(&request)?.body.contains(line_break_or_control) {
            invalid!(body => "Send a single line of plain text.");
        }
        let audience = match (input.kind, input.player_id, input.group_id) {
            (Kind::Island, Sometimes::Missing, Sometimes::Missing) => Audience::Island,
            (Kind::Individual, Sometimes::Present(id), Sometimes::Missing) => Audience::Individual(id),
            (Kind::Group, Sometimes::Missing, Sometimes::Present(id)) => Audience::Group(id),
            _ => invalid!(kind => "Choose exactly one chat audience."),
        };
        Ok(Json(
            Action::Send(audience, input.body).apply(&player, input.room).await?,
        ))
    }
}

pub mod friends {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::chat))]
    #[serde(deny_unknown_fields)]
    pub struct Offer {
        #[validate(required)]
        room: Uuid,
        #[transform(uppercase)]
        #[validate(required, regex(r"^[A-Z2-7]{16}$"))]
        code: Sometimes<String>,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        player_id: Sometimes<u64>,
    }

    #[laravel::input]
    #[validate(authorize(UserPolicy::chat))]
    #[serde(deny_unknown_fields)]
    pub struct Player {
        #[validate(required)]
        room: Uuid,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        player_id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Offer>,
    ) -> laravel::Result<Json<ChatState>> {
        let offer = match (input.player_id, input.code) {
            (Sometimes::Present(id), Sometimes::Missing) => Action::OfferHere(id),
            (Sometimes::Missing, Sometimes::Present(code)) => Action::OfferCode(code),
            _ => invalid!(code => "Choose a nearby player or enter a friend code."),
        };
        Ok(Json(offer.apply(&player, input.room).await?))
    }

    pub async fn update(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Player>,
    ) -> laravel::Result<Json<ChatState>> {
        Ok(Json(Action::Accept(input.player_id).apply(&player, input.room).await?))
    }

    pub async fn destroy(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Player>,
    ) -> laravel::Result<Json<ChatState>> {
        Ok(Json(
            Action::RemoveFriend(input.player_id).apply(&player, input.room).await?,
        ))
    }
}

pub mod groups {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::chat))]
    #[serde(deny_unknown_fields)]
    pub struct Create {
        #[validate(required)]
        room: Uuid,
        #[validate(required, max_length(36), not_regex(r"[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))]
        name: String,
        #[validate(
            bail,
            required,
            min_items(1),
            max_items(15),
            distinct,
            each(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))
        )]
        player_ids: Vec<u64>,
    }

    #[laravel::input]
    #[validate(authorize(UserPolicy::chat))]
    #[serde(deny_unknown_fields)]
    pub struct Member {
        #[validate(required)]
        room: Uuid,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        group_id: u64,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        player_id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        input: ValidRequest<Create>,
    ) -> laravel::Result<Json<ChatState>> {
        let (input, request) = input.into_parts();
        if original::<Create>(&request)?.name.contains(line_break_or_control) {
            invalid!(name => "Use a single line of plain text.");
        }
        let create = Action::CreateGroup(input.name, input.player_ids);
        Ok(Json(create.apply(&player, input.room).await?))
    }

    pub async fn update(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Member>,
    ) -> laravel::Result<Json<ChatState>> {
        let add = Action::AddMember(input.group_id, input.player_id);
        Ok(Json(add.apply(&player, input.room).await?))
    }

    pub async fn destroy(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Member>,
    ) -> laravel::Result<Json<ChatState>> {
        let remove = Action::RemoveMember(input.group_id, input.player_id);
        Ok(Json(remove.apply(&player, input.room).await?))
    }
}
