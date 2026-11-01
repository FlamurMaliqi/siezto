CREATE TABLE "billed_months" (
	"month" text PRIMARY KEY NOT NULL,
	"billed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commissions" (
	"booking_id" uuid PRIMARY KEY NOT NULL,
	"invoice_id" uuid NOT NULL,
	"payout_id" uuid NOT NULL,
	"approved_on" date NOT NULL,
	"room_cents" integer NOT NULL,
	"commission_bps" integer NOT NULL,
	"creator_bps" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"creator_cents" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"hotel_id" uuid NOT NULL,
	"month" text NOT NULL,
	"currency" text NOT NULL,
	"total_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	CONSTRAINT "invoices_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"month" text NOT NULL,
	"currency" text NOT NULL,
	"total_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "payout_details" text;--> statement-breakpoint
-- Hotels made before this get the whole commission as the creator's share, until someone changes it.
ALTER TABLE "hotels" ADD COLUMN "creator_bps" integer;--> statement-breakpoint
UPDATE "hotels" SET "creator_bps" = "commission_bps";--> statement-breakpoint
ALTER TABLE "hotels" ALTER COLUMN "creator_bps" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_month_billed_months_month_fk" FOREIGN KEY ("month") REFERENCES "public"."billed_months"("month") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_month_billed_months_month_fk" FOREIGN KEY ("month") REFERENCES "public"."billed_months"("month") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_hotel_month_currency_unique" ON "invoices" USING btree ("hotel_id","month","currency");--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_creator_month_currency_unique" ON "payouts" USING btree ("creator_id","month","currency");--> statement-breakpoint
ALTER TABLE "hotels" ADD CONSTRAINT "hotels_creator_bps_range" CHECK ("hotels"."creator_bps" between 0 and "hotels"."commission_bps");