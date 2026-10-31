CREATE TABLE "connect_requests" (
	"state" text PRIMARY KEY NOT NULL,
	"hotel_id" uuid NOT NULL,
	"verifier" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"hotel_id" uuid PRIMARY KEY NOT NULL,
	"booking_system" text NOT NULL,
	"external_hotel_id" text NOT NULL,
	"external_hotel_name" text NOT NULL,
	"credentials" text,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disconnected_at" timestamp with time zone,
	"caught_up_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "received_events" (
	"booking_system" text NOT NULL,
	"event_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "received_events_booking_system_event_id_pk" PRIMARY KEY("booking_system","event_id")
);
--> statement-breakpoint
ALTER TABLE "bookings" ALTER COLUMN "code_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "version" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "extras_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "codes" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "codes" ADD COLUMN "external_retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "connect_requests" ADD CONSTRAINT "connect_requests_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connections_one_per_external_hotel" ON "connections" USING btree ("booking_system","external_hotel_id") WHERE "connections"."disconnected_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_hotel_external_unique" ON "bookings" USING btree ("hotel_id","external_id") WHERE "bookings"."external_id" is not null;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_extras_not_negative" CHECK ("bookings"."extras_cents" >= 0);