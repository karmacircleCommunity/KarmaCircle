DROP TABLE "products" CASCADE;--> statement-breakpoint
DROP TABLE "problem_reports" CASCADE;--> statement-breakpoint
ALTER TABLE "payment_orders" DROP COLUMN "supporter_email";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "cart";