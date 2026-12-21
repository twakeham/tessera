CREATE TABLE "old_slug" (
	"kind" text NOT NULL,
	"scope" text NOT NULL,
	"slug" text NOT NULL,
	"target" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "old_slug_kind_scope_slug_pk" PRIMARY KEY("kind","scope","slug")
);
--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "record" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "slug" text;--> statement-breakpoint
CREATE UNIQUE INDEX "app_workspace_slug_idx" ON "app" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "record_app_code_idx" ON "record" USING btree ("app_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_slug_idx" ON "workspace" USING btree ("slug");