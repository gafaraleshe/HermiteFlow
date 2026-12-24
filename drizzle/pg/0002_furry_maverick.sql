-- Safe to paste into the Supabase SQL Editor and safe to run twice.
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "address" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "vat_number" varchar(32);--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "payment_details" text;--> statement-breakpoint
ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;
