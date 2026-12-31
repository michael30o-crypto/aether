CREATE TABLE "airports" (
	"icao" text PRIMARY KEY NOT NULL,
	"iata" text,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL
);
--> statement-breakpoint
ALTER TABLE "call_logs" ADD COLUMN "seller_response" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "scope" text DEFAULT 'us' NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "country_pref" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "min_range_nm" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "min_passengers" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "max_age_years" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "destination" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "route_nm" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "price_basis" text DEFAULT 'any' NOT NULL;--> statement-breakpoint
ALTER TABLE "ingest_runs" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "ask_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "ask_source" text;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "serial_number" text;--> statement-breakpoint
ALTER TABLE "world_aircraft" ADD COLUMN "source" text DEFAULT 'OpenSky' NOT NULL;--> statement-breakpoint
CREATE INDEX "airports_iata_idx" ON "airports" USING btree ("iata");