-- The Knowledge Base assistant does not save chats. Removes the chat tables an earlier
-- version of 019 created (no-op on databases that never had them). Re-runnable.
DROP TABLE IF EXISTS kb_messages;
DROP TABLE IF EXISTS kb_conversations;
