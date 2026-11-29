CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_analytics_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_handle" text NOT NULL,
	"event_type" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"demo_key" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_analytics_events_demo_key_unique" UNIQUE("demo_key"),
	CONSTRAINT "organization_analytics_event_type_check" CHECK ("organization_analytics_events"."event_type" in ('profile_view'))
);
--> statement-breakpoint
CREATE TABLE "organization_follows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_handle" text NOT NULL,
	"follower_email" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_follows_handle_email_unique" UNIQUE("organization_handle","follower_email")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text NOT NULL,
	"name" text NOT NULL,
	"owner_email" text NOT NULL,
	"tag" text,
	"domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"description" text,
	"team_size" integer,
	"city" text,
	"state" text,
	"address" text,
	"map_iframe" text,
	"website" text,
	"contact_email" text,
	"contact_phone" text,
	"logo" text,
	"cover" text,
	"gallery" text[] DEFAULT '{}'::text[] NOT NULL,
	"social_links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"leadership" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sponsorship_enabled" boolean DEFAULT false NOT NULL,
	"funds_raised" double precision,
	"funds_goal" double precision,
	"raised_via_platform_paise" bigint DEFAULT 0 NOT NULL,
	"followers" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"members" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_handle_unique" UNIQUE("handle"),
	CONSTRAINT "organizations_status_check" CHECK ("organizations"."status" in ('draft', 'live', 'suspended')),
	CONSTRAINT "organizations_team_size_check" CHECK ("organizations"."team_size" >= 1),
	CONSTRAINT "organizations_funds_raised_check" CHECK ("organizations"."funds_raised" >= 0),
	CONSTRAINT "organizations_funds_goal_check" CHECK ("organizations"."funds_goal" >= 0),
	CONSTRAINT "organizations_raised_via_platform_check" CHECK ("organizations"."raised_via_platform_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_type" text DEFAULT 'individual' NOT NULL,
	"user_name" text NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"phone" text,
	"profile_picture" text,
	"banner_picture" text,
	"password" text NOT NULL,
	"description" text,
	"address" jsonb,
	"has_completed_profile" boolean DEFAULT false NOT NULL,
	"cart" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"token_version" integer DEFAULT 0 NOT NULL,
	"reset_password_token" text,
	"reset_password_expires" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_user_name_unique" UNIQUE("user_name"),
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_user_type_check" CHECK ("users"."user_type" in ('individual', 'organization'))
);
--> statement-breakpoint
ALTER TABLE "organization_analytics_events" ADD CONSTRAINT "organization_analytics_events_organization_handle_organizations_handle_fk" FOREIGN KEY ("organization_handle") REFERENCES "public"."organizations"("handle") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "organization_follows" ADD CONSTRAINT "organization_follows_organization_handle_organizations_handle_fk" FOREIGN KEY ("organization_handle") REFERENCES "public"."organizations"("handle") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "organization_follows" ADD CONSTRAINT "organization_follows_follower_email_users_email_fk" FOREIGN KEY ("follower_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_owner_email_users_email_fk" FOREIGN KEY ("owner_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "rate_limits_reset_at_idx" ON "rate_limits" USING btree ("reset_at");--> statement-breakpoint
CREATE INDEX "organization_analytics_handle_occurred_at_idx" ON "organization_analytics_events" USING btree ("organization_handle","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "organization_analytics_occurred_at_idx" ON "organization_analytics_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "organization_follows_email_created_at_idx" ON "organization_follows" USING btree ("follower_email","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "organization_follows_handle_created_at_idx" ON "organization_follows" USING btree ("organization_handle","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "organizations_owner_email_idx" ON "organizations" USING btree ("owner_email");--> statement-breakpoint
CREATE INDEX "organizations_directory_idx" ON "organizations" USING btree ("status","sponsorship_enabled" DESC NULLS LAST,"verified" DESC NULLS LAST,"created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "users_user_type_created_at_idx" ON "users" USING btree ("user_type","created_at","id");--> statement-breakpoint
CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "users_reset_password_token_idx" ON "users" USING btree ("reset_password_token");