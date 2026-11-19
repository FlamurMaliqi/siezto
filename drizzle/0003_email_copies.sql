CREATE TABLE "booking_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"message_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"from_address" text NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"sent_at" text NOT NULL,
	"text_body" text NOT NULL,
	"html_body" text NOT NULL,
	"reading" jsonb,
	"read_at" timestamp with time zone,
	"outcome" text DEFAULT 'unread' NOT NULL,
	"note" text,
	"booking_id" uuid,
	"checked_at" timestamp with time zone,
	CONSTRAINT "booking_emails_message_id_unique" UNIQUE("message_id"),
	CONSTRAINT "booking_emails_outcome_known" CHECK ("booking_emails"."outcome" in ('unread', 'booked', 'updated', 'not_ours', 'not_a_booking', 'check'))
);
--> statement-breakpoint
CREATE TABLE "email_copies" (
	"hotel_id" uuid PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"turned_on_at" timestamp with time zone DEFAULT now() NOT NULL,
	"turned_off_at" timestamp with time zone,
	CONSTRAINT "email_copies_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "email_fetches" (
	"mailbox" text PRIMARY KEY NOT NULL,
	"fetched_up_to" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking_emails" ADD CONSTRAINT "booking_emails_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_emails" ADD CONSTRAINT "booking_emails_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_copies" ADD CONSTRAINT "email_copies_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_emails_hotel_received" ON "booking_emails" USING btree ("hotel_id","received_at");