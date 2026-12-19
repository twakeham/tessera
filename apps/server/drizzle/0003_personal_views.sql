CREATE TABLE "personal_view" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"app_id" text NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"def" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "view_tweaks" (
	"user_id" text NOT NULL,
	"app_id" text NOT NULL,
	"view" text NOT NULL,
	"tweaks" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "view_tweaks_user_id_app_id_view_pk" PRIMARY KEY("user_id","app_id","view")
);
--> statement-breakpoint
ALTER TABLE "personal_view" ADD CONSTRAINT "personal_view_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_view" ADD CONSTRAINT "personal_view_app_id_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "view_tweaks" ADD CONSTRAINT "view_tweaks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "view_tweaks" ADD CONSTRAINT "view_tweaks_app_id_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_view_user_app_idx" ON "personal_view" USING btree ("user_id","app_id");