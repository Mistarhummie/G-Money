-- Staked matches against the bot. Every statement is safe to run again (previews share one test database).
CREATE TABLE IF NOT EXISTS "bot_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"game" text NOT NULL,
	"stake_kes" integer DEFAULT 0 NOT NULL,
	"bot_score" integer,
	"status" text DEFAULT 'playing' NOT NULL,
	"prize_kes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "game_sessions" ADD COLUMN IF NOT EXISTS "bot_match_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "bot_matches" ADD CONSTRAINT "bot_matches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bot_matches_user_status_idx" ON "bot_matches" USING btree ("user_id","status");
