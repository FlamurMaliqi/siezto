CREATE TABLE "creator_emails" (
	"email" text PRIMARY KEY NOT NULL,
	"creator_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_sign_in_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"link_hash" text NOT NULL,
	"code_hash" text NOT NULL,
	"code_tries" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "creator_sign_in_requests_link_hash_unique" UNIQUE("link_hash")
);
--> statement-breakpoint
ALTER TABLE "creator_emails" ADD CONSTRAINT "creator_emails_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_sessions" ADD CONSTRAINT "creator_sessions_email_creator_emails_email_fk" FOREIGN KEY ("email") REFERENCES "public"."creator_emails"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_sign_in_requests" ADD CONSTRAINT "creator_sign_in_requests_email_creator_emails_email_fk" FOREIGN KEY ("email") REFERENCES "public"."creator_emails"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_sign_in_requests_email_created" ON "creator_sign_in_requests" USING btree ("email","created_at");