CREATE TABLE "action_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "signature_requests" ADD COLUMN "signed_document_hash" text;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD COLUMN "consent_version" text;--> statement-breakpoint
CREATE INDEX "limits_reset_idx" ON "action_limits" USING btree ("reset_at");--> statement-breakpoint
CREATE UNIQUE INDEX "watch_org_icao_unique" ON "aircraft_watch" USING btree ("organization_id","icao24");--> statement-breakpoint
CREATE UNIQUE INDEX "deals_contact_unique" ON "deals" USING btree ("organization_id","contact_id");--> statement-breakpoint
CREATE INDEX "activity_last_seen_idx" ON "flight_activity" USING btree ("last_seen");--> statement-breakpoint
CREATE UNIQUE INDEX "listings_active_unique" ON "listings" USING btree ("organization_id","n_number") WHERE "listings"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "seq_active_unique" ON "sequence_enrollments" USING btree ("organization_id","contact_id","sequence_id") WHERE "sequence_enrollments"."status" = 'active';