CREATE TABLE "hotel_emails" (
	"email" text PRIMARY KEY NOT NULL,
	"hotel_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hotel_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sign_in_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"link_hash" text NOT NULL,
	"code_hash" text NOT NULL,
	"code_tries" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "sign_in_requests_link_hash_unique" UNIQUE("link_hash")
);
--> statement-breakpoint
ALTER TABLE "hotels" ADD COLUMN "website" text;--> statement-breakpoint
ALTER TABLE "hotels" ADD COLUMN "booking_engine" text;--> statement-breakpoint
ALTER TABLE "hotel_emails" ADD CONSTRAINT "hotel_emails_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hotel_sessions" ADD CONSTRAINT "hotel_sessions_email_hotel_emails_email_fk" FOREIGN KEY ("email") REFERENCES "public"."hotel_emails"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_requests" ADD CONSTRAINT "sign_in_requests_email_hotel_emails_email_fk" FOREIGN KEY ("email") REFERENCES "public"."hotel_emails"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sign_in_requests_email_created" ON "sign_in_requests" USING btree ("email","created_at");