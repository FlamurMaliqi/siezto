CREATE TABLE "monthly_check_bookings" (
	"check_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"mark" text,
	"marked_at" timestamp with time zone,
	CONSTRAINT "monthly_check_bookings_check_id_booking_id_pk" PRIMARY KEY("check_id","booking_id"),
	CONSTRAINT "monthly_check_bookings_mark_known" CHECK ("monthly_check_bookings"."mark" in ('cancelled', 'no_show'))
);
--> statement-breakpoint
CREATE TABLE "monthly_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"month" text NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"sent_to" text,
	CONSTRAINT "monthly_checks_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "outbox_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotels" ADD COLUMN "check_email" text;--> statement-breakpoint
ALTER TABLE "monthly_check_bookings" ADD CONSTRAINT "monthly_check_bookings_check_id_monthly_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."monthly_checks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_check_bookings" ADD CONSTRAINT "monthly_check_bookings_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_checks" ADD CONSTRAINT "monthly_checks_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_checks_hotel_month_unique" ON "monthly_checks" USING btree ("hotel_id","month");