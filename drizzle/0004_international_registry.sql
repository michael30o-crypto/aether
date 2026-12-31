ALTER TABLE "aircraft_watch" ALTER COLUMN "icao24" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "world_aircraft" DROP CONSTRAINT "world_aircraft_pkey";--> statement-breakpoint
ALTER TABLE "world_aircraft" ALTER COLUMN "icao24" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "max_passengers" integer;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "sale_date" text;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "sale_currency" text;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "sale_cents" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX "watch_org_registration_unique" ON "aircraft_watch" USING btree ("organization_id","n_number") WHERE "aircraft_watch"."icao24" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "world_source_registration" ON "world_aircraft" USING btree ("source","registration") WHERE "world_aircraft"."icao24" is null;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD CONSTRAINT "world_aircraft_icao24_unique" UNIQUE("icao24");