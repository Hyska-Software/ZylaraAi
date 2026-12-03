//! Session lifecycle: one Composio session per conversation, persisted in
//! SQLite and reused across turns.

use std::sync::Arc;

use anyhow::Result;

use super::client::ComposioClient;
use crate::db::Db;

pub struct ComposioSessionStore {
    db: Arc<Db>,
}

impl ComposioSessionStore {
    pub fn new(db: Arc<Db>) -> Self {
        Self { db }
    }

    /// Reuses the stored session when it belongs to the same local user. A
    /// different `user_id` (identity file replaced) starts a fresh session.
    pub async fn get_or_create(
        &self,
        client: &ComposioClient,
        conversation_id: &str,
        user_id: &str,
    ) -> Result<String> {
        if let Some((session_id, owner)) = self.db.composio_session(conversation_id)? {
            if owner == user_id {
                return Ok(session_id);
            }
            self.db.reset_composio_session(conversation_id)?;
        }
        let session_id = client.create_session(user_id).await?;
        self.db.upsert_composio_session(
            conversation_id,
            &session_id,
            user_id,
            crate::domain::now_ms(),
        )?;
        Ok(session_id)
    }

    pub fn reset(&self, conversation_id: &str) -> Result<()> {
        self.db.reset_composio_session(conversation_id)
    }
}
