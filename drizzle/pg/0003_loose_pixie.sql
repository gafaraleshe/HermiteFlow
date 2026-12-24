-- Safe to paste into the Supabase SQL Editor and safe to run twice.
CREATE TABLE IF NOT EXISTS "invoice_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"type" varchar(32) NOT NULL,
	"detail" text,
	"dedupe_key" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "recurring_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"frequency" varchar(12) NOT NULL,
	"anchor_day" integer NOT NULL,
	"next_run_date" date NOT NULL,
	"end_date" date,
	"auto_send" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"template" jsonb NOT NULL,
	"last_invoice_id" uuid,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "provider" SET DEFAULT 'manual';--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "discount_type" varchar(8);--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "discount_value" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "discount_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "amount_paid" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "reference" varchar(120);--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "public_token" varchar(64) DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "viewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "view_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "reminders_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "line_items" ADD COLUMN IF NOT EXISTS "tax_rate" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "payment_link_url" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "default_notes" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "invoice_prefix" varchar(12) DEFAULT 'INV' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "auto_reminders" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "reminder_days" jsonb DEFAULT '[-3,3,10]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "paid_on" date DEFAULT current_date NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "method" varchar(32);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "reference" varchar(255);--> statement-breakpoint
ALTER TABLE "invoice_events" DROP CONSTRAINT IF EXISTS "invoice_events_organization_id_organizations_id_fk";--> statement-breakpoint
ALTER TABLE "invoice_events" ADD CONSTRAINT "invoice_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_events" DROP CONSTRAINT IF EXISTS "invoice_events_invoice_id_invoices_id_fk";--> statement-breakpoint
ALTER TABLE "invoice_events" ADD CONSTRAINT "invoice_events_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" DROP CONSTRAINT IF EXISTS "recurring_invoices_organization_id_organizations_id_fk";--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" DROP CONSTRAINT IF EXISTS "recurring_invoices_client_id_clients_id_fk";--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_invoices" DROP CONSTRAINT IF EXISTS "recurring_invoices_last_invoice_id_invoices_id_fk";--> statement-breakpoint
ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_last_invoice_id_invoices_id_fk" FOREIGN KEY ("last_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoice_events_invoice_idx" ON "invoice_events" USING btree ("invoice_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_events_dedupe_idx" ON "invoice_events" USING btree ("invoice_id","dedupe_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recurring_invoices_org_idx" ON "recurring_invoices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recurring_invoices_due_idx" ON "recurring_invoices" USING btree ("active","next_run_date");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_public_token_idx" ON "invoices" USING btree ("public_token");--> statement-breakpoint
-- Only the server reads these two, so they get no access policy.
ALTER TABLE "invoice_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recurring_invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Invoices marked paid before payments were recorded: give each one its payment.
INSERT INTO "payments" ("organization_id", "invoice_id", "provider", "amount", "currency", "status", "paid_on")
SELECT i."organization_id", i."id", 'manual', i."total", i."currency", 'succeeded', coalesce(i."paid_at", i."updated_at")::date
FROM "invoices" i
WHERE i."status" = 'paid' AND i."total" > 0
  AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."invoice_id" = i."id" AND p."status" = 'succeeded');--> statement-breakpoint
UPDATE "invoices" i SET "amount_paid" = p."paid"
FROM (SELECT "invoice_id", sum("amount") AS "paid" FROM "payments" WHERE "status" = 'succeeded' GROUP BY "invoice_id") p
WHERE p."invoice_id" = i."id" AND i."amount_paid" <> p."paid";
