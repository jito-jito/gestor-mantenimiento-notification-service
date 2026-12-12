CREATE TYPE "notifications"."delivery_status" AS ENUM('pending', 'sent', 'failed', 'uncertain');--> statement-breakpoint
CREATE TABLE "notifications"."email_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"attempt" integer NOT NULL,
	"status" "notifications"."delivery_status" DEFAULT 'pending' NOT NULL,
	"provider" varchar(40) NOT NULL,
	"provider_message_id" varchar(200),
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "notifications"."email_deliveries" ADD CONSTRAINT "email_deliveries_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "notifications"."notifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_deliveries_notification_idx" ON "notifications"."email_deliveries" USING btree ("notification_id");