CREATE TABLE "jobs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "jobs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"dedupe_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "jobs_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "jobs_kind_check" CHECK ("jobs"."kind" in ('email', 'analytics_rollup')),
	CONSTRAINT "jobs_status_check" CHECK ("jobs"."status" in ('queued', 'done', 'dead'))
);
--> statement-breakpoint
CREATE TABLE "organization_view_daily" (
	"organization_handle" text NOT NULL,
	"day" date NOT NULL,
	"views" integer NOT NULL,
	"demo_views" integer NOT NULL,
	CONSTRAINT "organization_view_daily_organization_handle_day_pk" PRIMARY KEY("organization_handle","day")
);
--> statement-breakpoint
ALTER TABLE "organization_view_daily" ADD CONSTRAINT "organization_view_daily_organization_handle_organizations_handle_fk" FOREIGN KEY ("organization_handle") REFERENCES "public"."organizations"("handle") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "jobs_due_idx" ON "jobs" USING btree ("run_at","id") WHERE "jobs"."status" = 'queued';