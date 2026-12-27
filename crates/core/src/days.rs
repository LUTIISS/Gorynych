//! How much the person has done on GitHub, day by day, as the squares on their own page there: for the profile, so that nobody has to go there for that.
//! `gh` is asked only while somebody looks at it, and not more often than the squares change for an eye.

use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::Serialize;

use crate::core::Core;
use crate::github;
use crate::store::now;
use crate::tasks::Lacks;

const FRESH: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct GithubDay {
    /// `2026-12-27`, by the clock that the person has on GitHub.
    pub day: String,
    pub many: u32,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct GithubDays {
    /// Who the person is there. Missing when GitHub could not be asked.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub me: Option<String>,
    /// Of the last year, the oldest first, up to today.
    pub days: Vec<GithubDay>,
    /// In all of them.
    pub total: u32,
    pub at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lacks: Option<Lacks>,
    /// The command that helps.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repair: Option<String>,
}

#[derive(Default)]
pub(crate) struct Heard(tokio::sync::Mutex<Option<(Instant, GithubDays)>>);

impl Core {
    /// Whoever comes while it is being asked waits for the same answer. Without an answer the last one stays, with the reason beside it.
    pub async fn days(self: &Arc<Self>, anew: bool) -> Result<GithubDays> {
        let mut heard = self.heard_days.0.lock().await;
        if let Some((came, days)) = heard.as_ref()
            && !anew
            && came.elapsed() < FRESH
        {
            return Ok(days.clone());
        }
        let days = match github::days(github::HOST, &self.quiet_folder()).await {
            Ok((me, total, days)) => GithubDays { me: Some(me), days, total, at: now(), ..GithubDays::default() },
            Err(refused) => {
                let (lacks, repair) = refused.lacks.unzip();
                // Whoever has signed out does not want to see them any more.
                let before = heard.take().map(|(_, days)| days).filter(|_| lacks.is_none()).unwrap_or_default();
                GithubDays { problem: Some(refused.words), lacks, repair, ..before }
            }
        };
        // What went wrong is tried again as soon as somebody looks again.
        *heard = days.problem.is_none().then(|| (Instant::now(), days.clone()));
        Ok(days)
    }
}
