-- Fork-only (peterwangze/cherry-studio-app). Idempotent because the first fork
-- release created this table through its own `0013_boring_stingray` migration.
CREATE TABLE IF NOT EXISTS `preset_message` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
-- That release recorded a later timestamp than upstream's `0013_agent_session_branches`,
-- so the timestamp-ordered runner skips it on upgrade. Recreate its only statement.
CREATE INDEX IF NOT EXISTS `agent_session_forked_from_created_id_idx` ON `agent_session` (`forked_from_session_id`,`created_at`,`id`);
