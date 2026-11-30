CREATE TABLE "fact_sheets" (
	"hotel_id" uuid PRIMARY KEY NOT NULL,
	"town" text,
	"country" text,
	"place_fixed_by_hotel" boolean DEFAULT false NOT NULL,
	"website" text,
	"read_at" timestamp with time zone,
	"tried_at" timestamp with time zone,
	"problem" text,
	"reading_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hotel_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"text" text NOT NULL,
	"source_url" text,
	"fixed_by_hotel" boolean DEFAULT false NOT NULL,
	"ai_text" text,
	"removed" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hotel_facts_topic_known" CHECK ("hotel_facts"."topic" in ('location', 'getting_there', 'rooms', 'breakfast', 'pets', 'kids', 'parking', 'pool_spa', 'check_in_out', 'prices', 'other'))
);
--> statement-breakpoint
ALTER TABLE "fact_sheets" ADD CONSTRAINT "fact_sheets_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hotel_facts" ADD CONSTRAINT "hotel_facts_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hotel_facts_hotel" ON "hotel_facts" USING btree ("hotel_id");