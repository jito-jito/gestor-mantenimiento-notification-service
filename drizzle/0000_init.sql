CREATE SCHEMA "notifications";
--> statement-breakpoint
CREATE TYPE "notifications"."notification_status" AS ENUM('pending', 'sent', 'failed', 'uncertain', 'cancelled');--> statement-breakpoint
CREATE TABLE "notifications"."notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference_type" varchar(40) NOT NULL,
	"reference_id" uuid NOT NULL,
	"notification_type" varchar(40) NOT NULL,
	"recipient" varchar(254) NOT NULL,
	"subject" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"status" "notifications"."notification_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notifications_status_created_idx" ON "notifications"."notifications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "notifications_reference_idx" ON "notifications"."notifications" USING btree ("reference_type","reference_id");