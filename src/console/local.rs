use laravel::config::database::Source;
use laravel::console::{Console, command};
use laravel::db;
use url::Url;

// Use Laravel's resolved connection so the launcher never has to read the database password.
#[command("local:database", hide = true)]
async fn database(stage: String, console: &mut Console) -> laravel::Result<u8> {
    let config = laravel::config();
    let testing = config.app.env.as_str() == "testing";
    let Some(connection) = config.database.connections.get("postgres") else {
        return Ok(2);
    };
    let Source::Url(raw) = &connection.source else {
        return Ok(2);
    };
    let Some(url) = local_postgres(raw) else {
        return Ok(2);
    };
    let port = url.port().unwrap_or(5432);
    if !(testing || config.app.env.is_local())
        || std::env::var("DATABASE_URL").as_deref() != Ok(raw.as_str())
        || config.database.default != "postgres"
        || connection.read.is_some()
        || connection.write.is_some()
        || (testing && port == 55482 && url.path() == "/hearthstead")
    {
        return Ok(2);
    }

    let ok = match stage.as_str() {
        "endpoint" => {
            if url.username() == "hearthstead" && url.path() == "/hearthstead" && url.host_str() == Some("127.0.0.1") {
                console.line(format!("hearthstead:{port}"));
            } else {
                console.line("external");
            }
            true
        }
        "preflight" => {
            let empty = db::query!("SELECT NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public')")
                .scalar::<bool>()
                .await?
                == Some(true);
            empty || (hearthstead_schema().await? && (!testing || queue_matches(false).await?))
        }
        "empty" | "queued" if testing => queue_matches(stage == "queued").await?,
        _ => false,
    };
    Ok(if ok { 0 } else { 3 })
}

fn local_postgres(raw: &str) -> Option<Url> {
    let url = Url::parse(raw).ok()?;
    let name = url.path().strip_prefix('/')?;
    let safe = matches!(url.scheme(), "postgres" | "postgresql")
        && matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))
        && url.port() != Some(0)
        && url.fragment().is_none()
        && !matches!(name, "" | "postgres" | "template0" | "template1")
        && !name.contains(['%', '/'])
        && url
            .query_pairs()
            .all(|(key, _)| matches!(key.as_ref(), "sslmode" | "ssl-mode" | "application_name"));
    safe.then_some(url)
}

async fn hearthstead_schema() -> laravel::Result<bool> {
    Ok(db::query!(
        "SELECT to_regclass('public.homesteads') IS NOT NULL
        AND to_regclass('public.crops') IS NOT NULL AND to_regclass('public.placed_objects') IS NOT NULL"
    )
    .scalar::<bool>()
    .await?
        == Some(true))
}

async fn queue_matches(queued: bool) -> laravel::Result<bool> {
    let expected = i64::from(queued);
    Ok(db::query!(
        "SELECT NOT EXISTS (SELECT 1 FROM users)
            AND NOT EXISTS (SELECT 1 FROM homesteads)
            AND NOT EXISTS (SELECT 1 FROM failed_jobs)
            AND (SELECT count(*) FROM jobs) = {expected}
            AND (SELECT count(*) FROM jobs WHERE queue = 'homesteads' AND attempts = 0 AND reserved_at IS NULL) = {expected}"
    ).scalar::<bool>().await? == Some(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::AdvanceHomesteads;
    use laravel::testing::prelude::*;

    #[test]
    fn requires_a_named_local_database_without_endpoint_overrides() {
        assert!(local_postgres("postgres://127.0.0.1:55482/hearthstead").is_some());
        assert!(local_postgres("postgresql://localhost/qa?sslmode=disable").is_some());
        for invalid in [
            "postgres://example.invalid/qa",
            "postgres://localhost/",
            "postgres://localhost//postgres",
            "postgres://localhost/template1",
            "postgres://localhost/qa?host=example.invalid",
            "postgres://localhost/qa?dbname=postgres",
            "postgres://localhost/qa?port=55482",
        ] {
            assert!(local_postgres(invalid).is_none());
        }
    }

    fn database_queue() -> Application {
        crate::testing::configure()
            .with_envs([("QUEUE_CONNECTION", "database")])
            .create()
    }

    #[laravel::test(app = database_queue)]
    async fn scheduler_checks_require_a_clean_game_and_one_fresh_job(app: Application) -> laravel::Result<()> {
        assert!(hearthstead_schema().await?);
        assert!(queue_matches(false).await?);
        assert!(!queue_matches(true).await?);
        AdvanceHomesteads
            .dispatch()
            .on_connection("database")
            .on_queue("homesteads")
            .await?;
        app.assert_database_count("jobs", 1).await;
        assert!(queue_matches(true).await?);
        assert!(!queue_matches(false).await?);
        app.post("/game/session").json(json!({})).await.assert_ok();
        assert!(!queue_matches(true).await?);
        Ok(())
    }
}
