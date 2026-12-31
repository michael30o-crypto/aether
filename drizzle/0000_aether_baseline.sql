CREATE TABLE "aircraft_watch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"n_number" text NOT NULL,
	"icao24" text NOT NULL,
	"label" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "call_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"note" text,
	"follow_up_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"budget_usd" bigint,
	"want_make" text,
	"want_model" text,
	"state_pref" text,
	"notes" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"email" text,
	"phone" text,
	"kind" text DEFAULT 'owner' NOT NULL,
	"verified_source" text,
	"registry_n_number" text,
	"street" text,
	"city" text,
	"state" text,
	"country" text,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"title" text NOT NULL,
	"aircraft" text,
	"stage" text DEFAULT 'lead' NOT NULL,
	"value_usd" bigint,
	"contact_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"deal_id" uuid,
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_data" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faa_aircraft_ref" (
	"code" text PRIMARY KEY NOT NULL,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"type_aircraft" text,
	"type_engine" text,
	"category" text,
	"num_engines" integer,
	"num_seats" integer,
	"weight_class" text,
	"cruising_speed" integer
);
--> statement-breakpoint
CREATE TABLE "faa_dereg" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"n_number" text NOT NULL,
	"serial_number" text NOT NULL,
	"mfr_mdl_code" text NOT NULL,
	"year_mfr" integer,
	"registrant_name" text,
	"street" text,
	"city" text,
	"state" text,
	"country" text,
	"air_worth_date" text,
	"cancel_date" text,
	"status_code" text,
	"mode_s_code_hex" text
);
--> statement-breakpoint
CREATE TABLE "faa_registrations" (
	"n_number" text PRIMARY KEY NOT NULL,
	"serial_number" text NOT NULL,
	"mfr_mdl_code" text NOT NULL,
	"year_mfr" integer,
	"registrant_type" text,
	"registrant_name" text,
	"street" text,
	"street2" text,
	"city" text,
	"state" text,
	"zip_code" text,
	"country" text,
	"last_action_date" text,
	"cert_issue_date" text,
	"airworthiness_date" text,
	"expiration_date" text,
	"status_code" text,
	"mode_s_code_hex" text
);
--> statement-breakpoint
CREATE TABLE "flight_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"icao24" text NOT NULL,
	"first_seen" timestamp NOT NULL,
	"last_seen" timestamp NOT NULL,
	"callsign" text,
	"dep_airport" text,
	"arr_airport" text,
	"source" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingest_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"row_count" integer,
	"note" text,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"n_number" text NOT NULL,
	"kind" text DEFAULT 'sale' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"asking_usd" bigint,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_comps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"year_mfr" integer,
	"price_usd" bigint NOT NULL,
	"price_type" text DEFAULT 'asking' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"source_ref" text,
	"total_time_hours" integer,
	"observed_at" timestamp NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sequence_enrollments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sequence_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"current_step" integer DEFAULT 1 NOT NULL,
	"next_due_at" timestamp NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sequence_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence_id" uuid NOT NULL,
	"step_no" integer NOT NULL,
	"kind" text NOT NULL,
	"days_after" integer DEFAULT 0 NOT NULL,
	"template" text
);
--> statement-breakpoint
CREATE TABLE "sequences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"token" text NOT NULL,
	"n_number" text NOT NULL,
	"headline" text,
	"note" text,
	"asking_usd" bigint,
	"views" integer DEFAULT 0 NOT NULL,
	"last_viewed_at" timestamp,
	"revoked" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "share_links_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "signature_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"token" text NOT NULL,
	"signer_name" text NOT NULL,
	"signer_email" text,
	"message" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"signature_data" text,
	"signed_name" text,
	"signed_at" timestamp,
	"views" integer DEFAULT 0 NOT NULL,
	"last_viewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "signature_requests_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"password_hash" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "world_aircraft" (
	"icao24" text PRIMARY KEY NOT NULL,
	"registration" text,
	"manufacturer" text,
	"model" text,
	"typecode" text,
	"operator" text,
	"owner" text,
	"country" text,
	"built" text,
	"category_description" text
);
--> statement-breakpoint
ALTER TABLE "aircraft_watch" ADD CONSTRAINT "aircraft_watch_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_comps" ADD CONSTRAINT "market_comps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_sequence_id_sequences_id_fk" FOREIGN KEY ("sequence_id") REFERENCES "public"."sequences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_steps" ADD CONSTRAINT "sequence_steps_sequence_id_sequences_id_fk" FOREIGN KEY ("sequence_id") REFERENCES "public"."sequences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "watch_org_idx" ON "aircraft_watch" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "watch_icao_idx" ON "aircraft_watch" USING btree ("icao24");--> statement-breakpoint
CREATE INDEX "call_logs_org_idx" ON "call_logs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "call_logs_contact_idx" ON "call_logs" USING btree ("contact_id","created_at");--> statement-breakpoint
CREATE INDEX "clients_org_idx" ON "clients" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "contacts_org_idx" ON "contacts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "deals_org_idx" ON "deals" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "documents_org_idx" ON "documents" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "faa_ref_make_idx" ON "faa_aircraft_ref" USING btree ("make");--> statement-breakpoint
CREATE INDEX "faa_dereg_serial_idx" ON "faa_dereg" USING btree ("serial_number","mfr_mdl_code");--> statement-breakpoint
CREATE INDEX "faa_dereg_n_idx" ON "faa_dereg" USING btree ("n_number");--> statement-breakpoint
CREATE INDEX "faa_reg_mfr_idx" ON "faa_registrations" USING btree ("mfr_mdl_code");--> statement-breakpoint
CREATE INDEX "faa_reg_name_idx" ON "faa_registrations" USING btree ("registrant_name");--> statement-breakpoint
CREATE INDEX "faa_reg_state_idx" ON "faa_registrations" USING btree ("state");--> statement-breakpoint
CREATE INDEX "faa_reg_serial_idx" ON "faa_registrations" USING btree ("serial_number");--> statement-breakpoint
CREATE INDEX "activity_icao_idx" ON "flight_activity" USING btree ("icao24","last_seen");--> statement-breakpoint
CREATE INDEX "listings_org_idx" ON "listings" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "listings_n_idx" ON "listings" USING btree ("n_number");--> statement-breakpoint
CREATE INDEX "comps_type_idx" ON "market_comps" USING btree ("make","model");--> statement-breakpoint
CREATE INDEX "comps_observed_idx" ON "market_comps" USING btree ("observed_at");--> statement-breakpoint
CREATE INDEX "comps_org_idx" ON "market_comps" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "seq_enroll_org_idx" ON "sequence_enrollments" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "seq_enroll_contact_idx" ON "sequence_enrollments" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "seq_steps_seq_idx" ON "sequence_steps" USING btree ("sequence_id","step_no");--> statement-breakpoint
CREATE INDEX "sequences_org_idx" ON "sequences" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "share_org_idx" ON "share_links" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "share_n_idx" ON "share_links" USING btree ("n_number");--> statement-breakpoint
CREATE INDEX "sig_req_org_idx" ON "signature_requests" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "sig_req_doc_idx" ON "signature_requests" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "world_reg_idx" ON "world_aircraft" USING btree ("registration");--> statement-breakpoint
CREATE INDEX "world_country_idx" ON "world_aircraft" USING btree ("country");--> statement-breakpoint
CREATE INDEX "world_model_idx" ON "world_aircraft" USING btree ("model");