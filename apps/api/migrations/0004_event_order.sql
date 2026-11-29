DROP INDEX "events_start_time_idx";--> statement-breakpoint
DROP INDEX "events_host_username_idx";--> statement-breakpoint
DROP INDEX "events_organizer_handle_idx";--> statement-breakpoint
CREATE INDEX "events_start_time_idx" ON "events" USING btree ("start_time","created_at","id");--> statement-breakpoint
CREATE INDEX "events_host_username_idx" ON "events" USING btree ("host_username","start_time" DESC NULLS LAST,"created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "events_organizer_handle_idx" ON "events" USING btree ("organizer_handle","start_time" DESC NULLS LAST,"created_at" DESC NULLS LAST,"id" DESC NULLS LAST);