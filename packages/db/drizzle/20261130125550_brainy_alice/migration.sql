CREATE TABLE "pending_installs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"state" text NOT NULL,
	"scopes" text[] NOT NULL,
	"redirect_uri" text NOT NULL,
	"callback_host" text,
	"provider_timestamp" integer,
	"request_id" text,
	"user_agent" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"failure_reason" text,
	"channel_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pending_installs_state_key" ON "pending_installs" ("state");--> statement-breakpoint
CREATE INDEX "pending_installs_org_shop_idx" ON "pending_installs" ("organization_id","provider","external_id","status");--> statement-breakpoint
CREATE INDEX "pending_installs_expires_at_idx" ON "pending_installs" ("expires_at");--> statement-breakpoint
ALTER TABLE "pending_installs" ADD CONSTRAINT "pending_installs_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pending_installs" ADD CONSTRAINT "pending_installs_channel_id_channels_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE SET NULL;