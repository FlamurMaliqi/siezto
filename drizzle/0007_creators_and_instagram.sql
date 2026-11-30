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
CREATE TABLE "instagram_accounts" (
	"creator_id" uuid PRIMARY KEY NOT NULL,
	"instagram_id" text NOT NULL,
	"app_user_id" text NOT NULL,
	"username" text NOT NULL,
	"token" text,
	"token_expires_at" timestamp with time zone,
	"token_issued_at" timestamp with time zone,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disconnected_at" timestamp with time zone,
	"assistant_on" boolean DEFAULT false NOT NULL,
	"problem" text
);
--> statement-breakpoint
CREATE TABLE "instagram_connect_requests" (
	"state" text PRIMARY KEY NOT NULL,
	"creator_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instagram_conversations" (
	"creator_id" uuid NOT NULL,
	"follower_id" text NOT NULL,
	"last_follower_message_at" timestamp with time zone,
	"creator_replied_at" timestamp with time zone,
	"hotel_id" uuid,
	"asked_at" timestamp with time zone,
	"asked_hotel_ids" jsonb,
	"asked_about_id" uuid,
	CONSTRAINT "instagram_conversations_creator_id_follower_id_pk" PRIMARY KEY("creator_id","follower_id")
);
--> statement-breakpoint
CREATE TABLE "instagram_deletions" (
	"code" text PRIMARY KEY NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "instagram_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"kind" text NOT NULL,
	"follower_id" text,
	"follower_name" text,
	"post_id" text,
	"text" text,
	"sent_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"hotel_id" uuid,
	"outcome" text DEFAULT 'waiting' NOT NULL,
	"note" text,
	"answer" text,
	"answered_at" timestamp with time zone,
	"answer_id" text,
	"click_tag" text,
	"clicks" integer DEFAULT 0 NOT NULL,
	"texts_deleted_at" timestamp with time zone,
	CONSTRAINT "instagram_messages_click_tag_unique" UNIQUE("click_tag"),
	CONSTRAINT "instagram_messages_kind_known" CHECK ("instagram_messages"."kind" in ('message', 'comment', 'story_reply', 'share')),
	CONSTRAINT "instagram_messages_outcome_known" CHECK ("instagram_messages"."outcome" in ('waiting', 'answered', 'asked', 'left', 'noted'))
);
--> statement-breakpoint
CREATE TABLE "instagram_posts" (
	"id" text PRIMARY KEY NOT NULL,
	"creator_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"caption" text,
	"permalink" text,
	"picture_url" text,
	"posted_at" timestamp with time zone,
	"hotel_id" uuid,
	"hotel_set_by" text
);
--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "tips" text;--> statement-breakpoint
ALTER TABLE "creator_emails" ADD CONSTRAINT "creator_emails_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_sessions" ADD CONSTRAINT "creator_sessions_email_creator_emails_email_fk" FOREIGN KEY ("email") REFERENCES "public"."creator_emails"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_sign_in_requests" ADD CONSTRAINT "creator_sign_in_requests_email_creator_emails_email_fk" FOREIGN KEY ("email") REFERENCES "public"."creator_emails"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_accounts" ADD CONSTRAINT "instagram_accounts_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_connect_requests" ADD CONSTRAINT "instagram_connect_requests_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_conversations" ADD CONSTRAINT "instagram_conversations_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_conversations" ADD CONSTRAINT "instagram_conversations_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_conversations" ADD CONSTRAINT "instagram_conversations_asked_about_id_instagram_messages_id_fk" FOREIGN KEY ("asked_about_id") REFERENCES "public"."instagram_messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_messages" ADD CONSTRAINT "instagram_messages_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_messages" ADD CONSTRAINT "instagram_messages_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_posts" ADD CONSTRAINT "instagram_posts_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instagram_posts" ADD CONSTRAINT "instagram_posts_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_sign_in_requests_email_created" ON "creator_sign_in_requests" USING btree ("email","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "instagram_accounts_one_per_account" ON "instagram_accounts" USING btree ("instagram_id") WHERE "instagram_accounts"."disconnected_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "instagram_messages_creator_external_unique" ON "instagram_messages" USING btree ("creator_id","external_id");--> statement-breakpoint
CREATE INDEX "instagram_messages_creator_follower" ON "instagram_messages" USING btree ("creator_id","follower_id","created_at");--> statement-breakpoint
CREATE INDEX "instagram_posts_creator_posted" ON "instagram_posts" USING btree ("creator_id","posted_at");