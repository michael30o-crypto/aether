CREATE TABLE "flight_history_progress" (
	"icao24" text PRIMARY KEY NOT NULL,
	"covered_through" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "contact_id" uuid;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clients_contact_idx" ON "clients" USING btree ("organization_id","contact_id");