CREATE TABLE "mcp_used_refresh_tokens" (
	"hash" text PRIMARY KEY NOT NULL,
	"token_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_used_refresh_tokens" ADD CONSTRAINT "mcp_used_refresh_tokens_token_id_mcp_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."mcp_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_used_refresh_tokens_token" ON "mcp_used_refresh_tokens" USING btree ("token_id");--> statement-breakpoint
-- Die bisher gespeicherte vorige Generation bleibt als verbraucht bekannt
INSERT INTO "mcp_used_refresh_tokens" ("hash", "token_id")
SELECT "previous_refresh_hash", "id" FROM "mcp_tokens" WHERE "previous_refresh_hash" IS NOT NULL ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "mcp_tokens" DROP COLUMN "previous_refresh_hash";