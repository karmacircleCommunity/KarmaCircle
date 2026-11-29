CREATE TABLE "event_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_uid" text NOT NULL,
	"email" text NOT NULL,
	"invited_by" text NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_invites_event_email_unique" UNIQUE("event_uid","email")
);
--> statement-breakpoint
CREATE TABLE "event_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_uid" text NOT NULL,
	"user_id" uuid NOT NULL,
	"attendee_email" text NOT NULL,
	"attendee_name" text NOT NULL,
	"status" text DEFAULT 'going' NOT NULL,
	"note" text,
	"decided_at" timestamp with time zone,
	"checked_in_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_registrations_event_user_unique" UNIQUE("event_uid","user_id"),
	CONSTRAINT "event_registrations_status_check" CHECK ("event_registrations"."status" in ('going', 'pending', 'waitlisted', 'declined'))
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"uid" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"host_username" text NOT NULL,
	"host_name" text NOT NULL,
	"organizer_handle" text NOT NULL,
	"cover_image" text,
	"mode" text NOT NULL,
	"address" text,
	"city" text,
	"state" text,
	"country" text,
	"map_iframe" text,
	"platform" text,
	"platform_link" text,
	"start_time" timestamp with time zone NOT NULL,
	"end_time" timestamp with time zone NOT NULL,
	"start_date" timestamp with time zone NOT NULL,
	"end_date" timestamp with time zone NOT NULL,
	"is_government_sponsored" boolean DEFAULT false NOT NULL,
	"access" text DEFAULT 'open' NOT NULL,
	"waitlist_enabled" boolean DEFAULT true NOT NULL,
	"timezone" text,
	"event_type" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"capacity" integer,
	"registration_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'published' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"about" text[] DEFAULT '{}'::text[] NOT NULL,
	"agenda" jsonb,
	"bring_along" text[] DEFAULT '{}'::text[] NOT NULL,
	"getting_there" text,
	"link_delivery" text,
	"join_requirements" text,
	"cost" jsonb,
	"fundraiser" jsonb,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"minimum_age" integer,
	"contact_email" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_uid_unique" UNIQUE("uid"),
	CONSTRAINT "events_mode_check" CHECK ("events"."mode" in ('Online', 'Offline', 'Hybrid')),
	CONSTRAINT "events_status_check" CHECK ("events"."status" in ('draft', 'published', 'cancelled')),
	CONSTRAINT "events_access_check" CHECK ("events"."access" in ('open', 'approval', 'invite')),
	CONSTRAINT "events_description_check" CHECK ("events"."status" = 'draft' or "events"."description" is not null),
	CONSTRAINT "events_capacity_check" CHECK ("events"."capacity" >= 1),
	CONSTRAINT "events_registration_count_check" CHECK ("events"."registration_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "event_invites" ADD CONSTRAINT "event_invites_event_uid_events_uid_fk" FOREIGN KEY ("event_uid") REFERENCES "public"."events"("uid") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "event_registrations" ADD CONSTRAINT "event_registrations_event_uid_events_uid_fk" FOREIGN KEY ("event_uid") REFERENCES "public"."events"("uid") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "event_registrations" ADD CONSTRAINT "event_registrations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_organizer_handle_organizations_handle_fk" FOREIGN KEY ("organizer_handle") REFERENCES "public"."organizations"("handle") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "event_invites_email_idx" ON "event_invites" USING btree ("email");--> statement-breakpoint
CREATE INDEX "event_registrations_user_id_idx" ON "event_registrations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "event_registrations_event_status_idx" ON "event_registrations" USING btree ("event_uid","status","created_at","id");--> statement-breakpoint
CREATE INDEX "events_start_time_idx" ON "events" USING btree ("start_time","id");--> statement-breakpoint
CREATE INDEX "events_end_time_idx" ON "events" USING btree ("end_time");--> statement-breakpoint
CREATE INDEX "events_host_username_idx" ON "events" USING btree ("host_username","start_time" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "events_organizer_handle_idx" ON "events" USING btree ("organizer_handle","start_time" DESC NULLS LAST,"id" DESC NULLS LAST);