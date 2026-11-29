DROP INDEX "events_end_time_idx";--> statement-breakpoint
DROP INDEX "organization_analytics_handle_occurred_at_idx";--> statement-breakpoint
CREATE INDEX "events_listed_start_time_idx" ON "events" USING btree ("start_time","created_at","id","end_time") WHERE "events"."status" <> 'draft';--> statement-breakpoint
CREATE INDEX "organization_view_daily_day_idx" ON "organization_view_daily" USING btree ("day");--> statement-breakpoint
CREATE INDEX "events_end_time_idx" ON "events" USING btree ("end_time") WHERE "events"."status" <> 'draft';--> statement-breakpoint
CREATE INDEX "organization_analytics_handle_occurred_at_idx" ON "organization_analytics_events" USING btree ("organization_handle","occurred_at" DESC NULLS LAST,"is_demo");