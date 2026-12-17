CREATE TABLE "app_version" (
	"app_id" text NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"color" text,
	"definition" jsonb NOT NULL,
	"replaced_at" timestamp DEFAULT now() NOT NULL,
	"replaced_by" text,
	CONSTRAINT "app_version_app_id_version_pk" PRIMARY KEY("app_id","version")
);
--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "draft_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "draft_updated_at" timestamp;--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "draft_updated_by" text;--> statement-breakpoint
ALTER TABLE "app_version" ADD CONSTRAINT "app_version_app_id_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_version" ADD CONSTRAINT "app_version_replaced_by_user_id_fk" FOREIGN KEY ("replaced_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_draft_updated_by_user_id_fk" FOREIGN KEY ("draft_updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;