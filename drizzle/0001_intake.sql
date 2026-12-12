ALTER TABLE "notifications"."notifications" ALTER COLUMN "reference_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ALTER COLUMN "notification_type" SET DATA TYPE varchar(80);--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "request_id" varchar(100);--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "recipient_user_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "recipient_name" varchar(120);--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "cancellation_reason" text;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "created_by" varchar(100) DEFAULT 'maintenance-service' NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX "notifications_due_idx" ON "notifications"."notifications" USING btree ("status","next_attempt_at");--> statement-breakpoint
ALTER TABLE "notifications"."notifications" ADD CONSTRAINT "notifications_request_id_unique" UNIQUE("request_id");