import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Creates the full design (26 tables) in an empty database. */
export class InitialSchema1798600000000 implements MigrationInterface {
  name = 'InitialSchema1798600000000';

  async up(db: QueryRunner): Promise<void> {
    await db.query('CREATE EXTENSION IF NOT EXISTS postgis');
    await db.query(`CREATE TABLE "hospitals" (
        "id" SERIAL NOT NULL,
        "name" character varying(150) NOT NULL,
        "address" character varying(255) NOT NULL,
        "city" character varying(100) NOT NULL,
        "phone" character varying(20) NOT NULL,
        "license_no" character varying(100) NOT NULL,
        "is_verified" boolean NOT NULL DEFAULT false,
        "location" geography(Point,4326),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_hospitals_license" UNIQUE (
        "license_no"),
        CONSTRAINT "PK_02738c80d71453bc3e369a01766" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_hospitals_location" ON "hospitals" USING gist ("location") `,
    );
    await db.query(
      `CREATE TYPE "public"."blood_group_enum" AS ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')`,
    );
    await db.query(
      `CREATE TYPE "public"."component_type_enum" AS ENUM('WHOLE_BLOOD', 'RED_CELLS', 'PLATELETS', 'PLASMA')`,
    );
    await db.query(`CREATE TABLE "blood_inventory" (
        "id" SERIAL NOT NULL,
        "hospital_id" integer NOT NULL,
        "blood_group" "public"."blood_group_enum" NOT NULL,
        "component_type" "public"."component_type_enum" NOT NULL,
        "units_available" integer NOT NULL DEFAULT '0',
        "units_on_hold" integer NOT NULL DEFAULT '0',
        CONSTRAINT "uq_inventory" UNIQUE (
        "hospital_id",
        "blood_group",
        "component_type"),
        CONSTRAINT "chk_units_on_hold" CHECK (
        "units_on_hold" BETWEEN 0 AND "units_available"),
        CONSTRAINT "chk_units_available" CHECK (
        "units_available" >= 0),
        CONSTRAINT "PK_29f99b6a5a088d1f47c48df633a" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."role_enum" AS ENUM('ADMIN', 'HOSPITAL_STAFF', 'DONOR', 'REQUESTER')`,
    );
    await db.query(`CREATE TABLE "users" (
        "id" SERIAL NOT NULL,
        "name" character varying(100) NOT NULL,
        "email" character varying(255) NOT NULL,
        "phone" character varying(20) NOT NULL,
        "password_hash" character varying(255) NOT NULL,
        "role" "public"."role_enum" NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "phone_verified_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_users_phone" UNIQUE (
        "phone"),
        CONSTRAINT "uq_users_email" UNIQUE (
        "email"),
        CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY (
        "id"))`);
    await db.query(`CREATE TABLE "patients" (
        "id" SERIAL NOT NULL,
        "requester_id" integer NOT NULL,
        "name" character varying(100) NOT NULL,
        "age" integer,
        "gender" character varying(20),
        "ward" character varying(50),
        "bed" character varying(50),
        "note" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_a7f0b9fcbb3469d5ec0b0aceaa7" PRIMARY KEY (
        "id"))`);
    await db.query(`CREATE TABLE "donor_circles" (
        "id" SERIAL NOT NULL,
        "requester_id" integer NOT NULL,
        "patient_id" integer NOT NULL,
        "hospital_id" integer NOT NULL,
        "blood_group" "public"."blood_group_enum" NOT NULL,
        "component_type" "public"."component_type_enum" NOT NULL,
        "units_needed" integer NOT NULL,
        "interval_days" integer NOT NULL,
        "next_date" date NOT NULL,
        "contact_consent" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_circle_units" CHECK (
        "units_needed" > 0),
        CONSTRAINT "chk_circle_interval" CHECK (
        "interval_days" BETWEEN 7 AND 365),
        CONSTRAINT "PK_fa5a1b27bdf879d3bafd5c4521d" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE UNIQUE INDEX "uq_donor_circle_active" ON "donor_circles"  ("patient_id") WHERE "is_active"`,
    );
    await db.query(
      `CREATE TYPE "public"."urgency_enum" AS ENUM('NORMAL', 'URGENT', 'CRITICAL')`,
    );
    await db.query(
      `CREATE TYPE "public"."request_status_enum" AS ENUM('PENDING_VERIFICATION', 'OPEN', 'STOCK_HELD', 'SEARCHING', 'MATCHED', 'FULFILLED', 'CANCELLED', 'EXPIRED')`,
    );
    await db.query(`CREATE TABLE "blood_requests" (
        "id" SERIAL NOT NULL,
        "requester_id" integer NOT NULL,
        "patient_id" integer NOT NULL,
        "hospital_id" integer NOT NULL,
        "blood_group" "public"."blood_group_enum" NOT NULL,
        "component_type" "public"."component_type_enum" NOT NULL,
        "units_needed" integer NOT NULL,
        "urgency" "public"."urgency_enum" NOT NULL DEFAULT 'NORMAL',
        "status" "public"."request_status_enum" NOT NULL DEFAULT 'PENDING_VERIFICATION',
        "needed_by" TIMESTAMP WITH TIME ZONE NOT NULL,
        "note" text,
        "verified_by" integer,
        "current_round" integer NOT NULL DEFAULT '0',
        "search_radius_km" integer,
        "next_round_at" TIMESTAMP WITH TIME ZONE,
        "contact_consent" boolean NOT NULL DEFAULT false,
        "circle_id" integer,
        "staff_reminded_at" TIMESTAMP WITH TIME ZONE,
        "admin_alerted_at" TIMESTAMP WITH TIME ZONE,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_units_needed" CHECK (
        "units_needed" > 0),
        CONSTRAINT "PK_8abbf692f9b2a595b8ba9762b81" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_blood_requests_next_round" ON "blood_requests"  ("next_round_at") WHERE "next_round_at" IS NOT NULL`,
    );
    await db.query(
      `CREATE UNIQUE INDEX "uq_blood_requests_live" ON "blood_requests"  ("patient_id", "hospital_id", "blood_group", "component_type") WHERE "status" IN ('PENDING_VERIFICATION','OPEN','STOCK_HELD','SEARCHING','MATCHED')`,
    );
    await db.query(
      `CREATE TYPE "public"."hold_status_enum" AS ENUM('ACTIVE', 'HANDED_OVER', 'RELEASED', 'EXPIRED')`,
    );
    await db.query(`CREATE TABLE "stock_holds" (
        "id" SERIAL NOT NULL,
        "request_id" integer NOT NULL,
        "inventory_id" integer NOT NULL,
        "units" integer NOT NULL,
        "status" "public"."hold_status_enum" NOT NULL DEFAULT 'ACTIVE',
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "ended_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_hold_units" CHECK (
        "units" > 0),
        CONSTRAINT "PK_f8786cc7ba39e902d770b427660" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_stock_holds_expiry" ON "stock_holds"  ("expires_at") WHERE "status" = 'ACTIVE'`,
    );
    await db.query(
      `CREATE UNIQUE INDEX "uq_stock_hold_active" ON "stock_holds"  ("request_id", "inventory_id") WHERE "status" = 'ACTIVE'`,
    );
    await db.query(
      `CREATE TYPE "public"."member_status_enum" AS ENUM('INVITED', 'ACTIVE', 'DECLINED', 'LEFT')`,
    );
    await db.query(`CREATE TABLE "circle_members" (
        "id" SERIAL NOT NULL,
        "circle_id" integer NOT NULL,
        "donor_id" integer NOT NULL,
        "status" "public"."member_status_enum" NOT NULL DEFAULT 'INVITED',
        "turn" integer NOT NULL DEFAULT '0',
        "responded_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_circle_member" UNIQUE (
        "circle_id",
        "donor_id"),
        CONSTRAINT "PK_942de7ef61927f89880cdd4e7eb" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."channel_enum" AS ENUM('EMAIL', 'WEB_PUSH')`,
    );
    await db.query(
      `CREATE TYPE "public"."notification_status_enum" AS ENUM('PENDING', 'SENT', 'FAILED', 'SKIPPED')`,
    );
    await db.query(`CREATE TABLE "notifications" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "channel" "public"."channel_enum" NOT NULL,
        "dedup_key" character varying(150) NOT NULL,
        "title" character varying(150) NOT NULL,
        "body" text NOT NULL,
        "status" "public"."notification_status_enum" NOT NULL DEFAULT 'PENDING',
        "tries" integer NOT NULL DEFAULT '0',
        "next_try_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "last_error" text,
        "sent_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_notification" UNIQUE (
        "dedup_key",
        "user_id",
        "channel"),
        CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_notifications_due" ON "notifications"  ("next_try_at") WHERE "status" = 'PENDING'`,
    );
    await db.query(`CREATE TABLE "push_subscriptions" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "endpoint" text NOT NULL,
        "p256dh" character varying(255) NOT NULL,
        "auth" character varying(255) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_push_endpoint" UNIQUE (
        "endpoint"),
        CONSTRAINT "PK_757fc8f00c34f66832668dc2e53" PRIMARY KEY (
        "id"))`);
    await db.query(`CREATE TABLE "phone_verifications" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "code_hash" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "wrong_tries" integer NOT NULL DEFAULT '0',
        "used_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_11ef2c1c5ed828b9636472db666" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_phone_verifications_user" ON "phone_verifications"  ("user_id", "created_at") `,
    );
    await db.query(`CREATE TABLE "settings" (
        "key" character varying(60) NOT NULL,
        "value" jsonb NOT NULL,
        "updated_by" integer NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_c8639b7626fa94ba8265628f214" PRIMARY KEY (
        "key"))`);
    await db.query(`CREATE TABLE "blocks" (
        "id" SERIAL NOT NULL,
        "blocker_id" integer NOT NULL,
        "blocked_id" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_block" UNIQUE (
        "blocker_id",
        "blocked_id"),
        CONSTRAINT "chk_no_self_block" CHECK (
        "blocker_id" <> "blocked_id"),
        CONSTRAINT "PK_8244fa1495c4e9222a01059244b" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."staff_status_enum" AS ENUM('INVITED', 'ACTIVE', 'REVOKED')`,
    );
    await db.query(`CREATE TABLE "hospital_staff" (
        "id" SERIAL NOT NULL,
        "hospital_id" integer NOT NULL,
        "user_id" integer,
        "invite_code" character varying(64) NOT NULL,
        "designation" character varying(100),
        "status" "public"."staff_status_enum" NOT NULL DEFAULT 'INVITED',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_4d9062b070a533aac2749a4fa69" UNIQUE (
        "user_id"),
        CONSTRAINT "UQ_d557bd784d3470f6aa5ffa79e98" UNIQUE (
        "invite_code"),
        CONSTRAINT "REL_4d9062b070a533aac2749a4fa6" UNIQUE (
        "user_id"),
        CONSTRAINT "PK_0bce34f374f8a52a077cbb1316d" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."report_reason_enum" AS ENUM('FAKE_REQUEST', 'HARASSMENT', 'SPAM', 'FALSE_INFORMATION', 'OTHER')`,
    );
    await db.query(
      `CREATE TYPE "public"."report_status_enum" AS ENUM('OPEN', 'UNDER_REVIEW', 'ACTION_TAKEN', 'DISMISSED')`,
    );
    await db.query(`CREATE TABLE "abuse_reports" (
        "id" SERIAL NOT NULL,
        "reporter_id" integer NOT NULL,
        "target_user_id" integer NOT NULL,
        "reason" "public"."report_reason_enum" NOT NULL,
        "details" text,
        "status" "public"."report_status_enum" NOT NULL DEFAULT 'OPEN',
        "resolution_note" text,
        "resolved_by" integer,
        "request_id" integer,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_no_self_report" CHECK (
        "reporter_id" <> "target_user_id"),
        CONSTRAINT "PK_6b8915bc224228819303a1205d4" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE UNIQUE INDEX "uq_abuse_reports_active" ON "abuse_reports"  ("reporter_id", "target_user_id") WHERE "status" IN ('OPEN','UNDER_REVIEW')`,
    );
    await db.query(`CREATE TABLE "audit_logs" (
        "id" SERIAL NOT NULL,
        "user_id" integer,
        "action" character varying(100) NOT NULL,
        "entity" character varying(100) NOT NULL,
        "entity_id" integer,
        "old_values" jsonb,
        "new_values" jsonb,
        "ip" character varying(64),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_audit_logs_entity" ON "audit_logs"  ("entity", "entity_id") `,
    );
    await db.query(`CREATE TABLE "inventory_thresholds" (
        "id" SERIAL NOT NULL,
        "hospital_id" integer NOT NULL,
        "blood_group" "public"."blood_group_enum" NOT NULL,
        "component_type" "public"."component_type_enum" NOT NULL,
        "min_units" integer NOT NULL,
        CONSTRAINT "uq_threshold" UNIQUE (
        "hospital_id",
        "blood_group",
        "component_type"),
        CONSTRAINT "chk_min_units" CHECK (
        "min_units" > 0),
        CONSTRAINT "PK_da1b3f5e56414f2378876b35096" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."camp_status_enum" AS ENUM('OPEN', 'FULL', 'CANCELLED', 'COMPLETED')`,
    );
    await db.query(`CREATE TABLE "donation_camps" (
        "id" SERIAL NOT NULL,
        "hospital_id" integer NOT NULL,
        "title" character varying(150) NOT NULL,
        "venue" character varying(255) NOT NULL,
        "city" character varying(100) NOT NULL,
        "camp_date" TIMESTAMP WITH TIME ZONE NOT NULL,
        "capacity" integer NOT NULL,
        "registered_count" integer NOT NULL DEFAULT '0',
        "status" "public"."camp_status_enum" NOT NULL DEFAULT 'OPEN',
        "created_by" integer NOT NULL,
        CONSTRAINT "chk_camp_registered" CHECK (
        "registered_count" BETWEEN 0 AND "capacity"),
        CONSTRAINT "chk_camp_capacity" CHECK (
        "capacity" > 0),
        CONSTRAINT "PK_0d2ce98535fbba47dc58149f91c" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."response_status_enum" AS ENUM('ASKED', 'ACCEPTED', 'STANDBY', 'DECLINED', 'WITHDRAWN', 'DONATED', 'CLOSED')`,
    );
    await db.query(`CREATE TABLE "request_responses" (
        "id" SERIAL NOT NULL,
        "request_id" integer NOT NULL,
        "donor_id" integer NOT NULL,
        "status" "public"."response_status_enum" NOT NULL DEFAULT 'ASKED',
        "note" text,
        "eta" TIMESTAMP WITH TIME ZONE,
        "round" integer NOT NULL,
        "distance_km" real,
        "contact_consent" boolean NOT NULL DEFAULT false,
        "asked_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "responded_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "uq_response" UNIQUE (
        "request_id",
        "donor_id"),
        CONSTRAINT "PK_2d1bf972dcf9e02e0c5b40f3206" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE UNIQUE INDEX "uq_response_one_commitment" ON "request_responses"  ("donor_id") WHERE "status" IN ('ACCEPTED','STANDBY')`,
    );
    await db.query(`CREATE TABLE "donations" (
        "id" SERIAL NOT NULL,
        "donor_id" integer NOT NULL,
        "hospital_id" integer NOT NULL,
        "request_id" integer,
        "camp_id" integer,
        "response_id" integer,
        "units" integer NOT NULL,
        "units_for_request" integer NOT NULL DEFAULT '0',
        "notes" text,
        "donated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_eb738b53f1f2ffa7cf60420e769" UNIQUE (
        "response_id"),
        CONSTRAINT "REL_eb738b53f1f2ffa7cf60420e76" UNIQUE (
        "response_id"),
        CONSTRAINT "chk_donation_units" CHECK (
        "units" BETWEEN 1 AND 2),
        CONSTRAINT "chk_donation_units_for_request" CHECK (
        "units_for_request" BETWEEN 0 AND "units"),
        CONSTRAINT "PK_c01355d6f6f50fc6d1b4a946abf" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."ledger_type_enum" AS ENUM('IN', 'OUT')`,
    );
    await db.query(`CREATE TABLE "inventory_transactions" (
        "id" SERIAL NOT NULL,
        "inventory_id" integer NOT NULL,
        "type" "public"."ledger_type_enum" NOT NULL,
        "units" integer NOT NULL,
        "reason" character varying(100) NOT NULL,
        "reference_type" character varying(50),
        "reference_id" integer,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_1527ad0fc2d0496fae430213de" CHECK (
        "units" > 0),
        CONSTRAINT "PK_9b7144851f08f9eededde7edd42" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."gender_enum" AS ENUM('MALE', 'FEMALE', 'OTHER')`,
    );
    await db.query(`CREATE TABLE "donor_profiles" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "blood_group" "public"."blood_group_enum" NOT NULL,
        "date_of_birth" date NOT NULL,
        "weight_kg" numeric(5,2) NOT NULL,
        "gender" "public"."gender_enum",
        "city" character varying(100) NOT NULL,
        "area" character varying(100),
        "is_available" boolean NOT NULL DEFAULT true,
        "last_donation_date" date,
        "self_reported_donation_date" date,
        "location" geography(Point,4326),
        "alerts_enabled" boolean NOT NULL DEFAULT true,
        "ready_reminder_enabled" boolean NOT NULL DEFAULT true,
        "ready_reminded_for" date,
        CONSTRAINT "uq_donor_profile_user" UNIQUE (
        "user_id"),
        CONSTRAINT "REL_ca54e5805ecbd7ab330b81910d" UNIQUE (
        "user_id"),
        CONSTRAINT "PK_c7eb1ad8d75cb2211177598eb72" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE INDEX "idx_donor_profiles_location" ON "donor_profiles" USING gist ("location") `,
    );
    await db.query(`CREATE TABLE "donor_locations" (
        "id" SERIAL NOT NULL,
        "donor_profile_id" integer NOT NULL,
        "label" character varying(50) NOT NULL,
        "city" character varying(100) NOT NULL,
        "area" character varying(100),
        CONSTRAINT "uq_donor_location" UNIQUE (
        "donor_profile_id",
        "label"),
        CONSTRAINT "PK_3c14005658351fe1c6de29be579" PRIMARY KEY (
        "id"))`);
    await db.query(
      `CREATE TYPE "public"."registration_status_enum" AS ENUM('REGISTERED', 'ATTENDED')`,
    );
    await db.query(`CREATE TABLE "camp_registrations" (
        "id" SERIAL NOT NULL,
        "camp_id" integer NOT NULL,
        "donor_id" integer NOT NULL,
        "slot_time" TIMESTAMP WITH TIME ZONE,
        "note" text,
        "status" "public"."registration_status_enum" NOT NULL DEFAULT 'REGISTERED',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_camp_registration" UNIQUE (
        "camp_id",
        "donor_id"),
        CONSTRAINT "PK_e7277a6950253e3373ef502bcce" PRIMARY KEY (
        "id"))`);
    await db.query(`CREATE TABLE "request_notes" (
        "id" SERIAL NOT NULL,
        "request_id" integer NOT NULL,
        "author_id" integer NOT NULL,
        "message" text NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ce022f96b941f49e690706a1767" PRIMARY KEY (
        "id"))`);
    await db.query(`CREATE TABLE "request_reviews" (
        "id" SERIAL NOT NULL,
        "request_id" integer NOT NULL,
        "requester_id" integer NOT NULL,
        "rating" integer NOT NULL,
        "comment" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_request_review" UNIQUE (
        "request_id"),
        CONSTRAINT "REL_0a7fdedeed392f9c22c3707755" UNIQUE (
        "request_id"),
        CONSTRAINT "chk_rating" CHECK (
        "rating" BETWEEN 1 AND 5),
        CONSTRAINT "PK_3dbf1257f4980c9d4ce3c7eab1b" PRIMARY KEY (
        "id"))`);
    await db.query(
      `ALTER TABLE "blood_inventory" ADD CONSTRAINT "FK_5ba05d851bf3031c5804985e695" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "patients" ADD CONSTRAINT "FK_f9fa107b949b4ee9acae35ab061" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donor_circles" ADD CONSTRAINT "FK_4217e558116159591bc9039261f" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donor_circles" ADD CONSTRAINT "FK_257905d4d9b586cb0f02085bf1d" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donor_circles" ADD CONSTRAINT "FK_e37f2cfebd169fdcef6ff359c7b" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blood_requests" ADD CONSTRAINT "FK_4d56a25d2262382cbcddab1e57e" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blood_requests" ADD CONSTRAINT "FK_a28034ac1bd7f9c83a3330cc220" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blood_requests" ADD CONSTRAINT "FK_c32df0cb2203eecf71728573dea" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blood_requests" ADD CONSTRAINT "FK_3a66581b57e808a0b1ec8d53aec" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blood_requests" ADD CONSTRAINT "FK_9047d1e49ff7ce5e663e458c46b" FOREIGN KEY ("circle_id") REFERENCES "donor_circles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "stock_holds" ADD CONSTRAINT "FK_6558a3b183a1b7de2bf3414f173" FOREIGN KEY ("request_id") REFERENCES "blood_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "stock_holds" ADD CONSTRAINT "FK_cf8e6ff7c77e6c6dfea35a2ed65" FOREIGN KEY ("inventory_id") REFERENCES "blood_inventory"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "circle_members" ADD CONSTRAINT "FK_881567d0cb208fa8854bb0b8ac4" FOREIGN KEY ("circle_id") REFERENCES "donor_circles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "circle_members" ADD CONSTRAINT "FK_6ca38327fa96c459f9f85e2a055" FOREIGN KEY ("donor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "notifications" ADD CONSTRAINT "FK_9a8a82462cab47c73d25f49261f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "push_subscriptions" ADD CONSTRAINT "FK_6771f119f1c06d2ccf38f238664" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "phone_verifications" ADD CONSTRAINT "FK_8d744bf96d403798ca0fca1b205" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "settings" ADD CONSTRAINT "FK_2e89ab90a38669764401e356223" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blocks" ADD CONSTRAINT "FK_74f530c6fbffc357047b263818d" FOREIGN KEY ("blocker_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "blocks" ADD CONSTRAINT "FK_8aa6c887bed61ad10829450f2f0" FOREIGN KEY ("blocked_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "hospital_staff" ADD CONSTRAINT "FK_72211cfa6e2065f2d87059f3f6c" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "hospital_staff" ADD CONSTRAINT "FK_4d9062b070a533aac2749a4fa69" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "abuse_reports" ADD CONSTRAINT "FK_b2b47a4aa2fde6b7e67ac2167d7" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "abuse_reports" ADD CONSTRAINT "FK_1e6fdc9da60b43302b23b83e071" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "abuse_reports" ADD CONSTRAINT "FK_a8ec2b7bc2f00c7baff0407414e" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "abuse_reports" ADD CONSTRAINT "FK_f1df8efd62ee94e704abd6a4ec8" FOREIGN KEY ("request_id") REFERENCES "blood_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "audit_logs" ADD CONSTRAINT "FK_bd2726fd31b35443f2245b93ba0" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "inventory_thresholds" ADD CONSTRAINT "FK_cc7cfefa0f98eedf3e64a385685" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donation_camps" ADD CONSTRAINT "FK_5d977349c00ac631de8cc64ad92" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donation_camps" ADD CONSTRAINT "FK_f3c54b9673a547a44fc9e40944e" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "request_responses" ADD CONSTRAINT "FK_a6e645d1c57eea089ab7c0a5666" FOREIGN KEY ("request_id") REFERENCES "blood_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "request_responses" ADD CONSTRAINT "FK_49cdf9ee7fb747387cec6aac6e9" FOREIGN KEY ("donor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donations" ADD CONSTRAINT "FK_6d627a82b263d4ad02bd2255930" FOREIGN KEY ("donor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donations" ADD CONSTRAINT "FK_f7b0db10e8122c6b9b06155dc82" FOREIGN KEY ("hospital_id") REFERENCES "hospitals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donations" ADD CONSTRAINT "FK_a228f2f7115514ea82cd1c739c8" FOREIGN KEY ("request_id") REFERENCES "blood_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donations" ADD CONSTRAINT "FK_651209819eae594611e0126e0b9" FOREIGN KEY ("camp_id") REFERENCES "donation_camps"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donations" ADD CONSTRAINT "FK_eb738b53f1f2ffa7cf60420e769" FOREIGN KEY ("response_id") REFERENCES "request_responses"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "inventory_transactions" ADD CONSTRAINT "FK_f0ece5f39fcf22fcbe0c69e0c1d" FOREIGN KEY ("inventory_id") REFERENCES "blood_inventory"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donor_profiles" ADD CONSTRAINT "FK_ca54e5805ecbd7ab330b81910d6" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "donor_locations" ADD CONSTRAINT "FK_cd985d8a5b421a2ecf85bc3716f" FOREIGN KEY ("donor_profile_id") REFERENCES "donor_profiles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "camp_registrations" ADD CONSTRAINT "FK_9ba8464fda7449e07ff5f5fa416" FOREIGN KEY ("camp_id") REFERENCES "donation_camps"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "camp_registrations" ADD CONSTRAINT "FK_09b3a953e5971bdc4acb332d572" FOREIGN KEY ("donor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "request_notes" ADD CONSTRAINT "FK_bb59e4f94d834031139452652c5" FOREIGN KEY ("request_id") REFERENCES "blood_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "request_notes" ADD CONSTRAINT "FK_7d84490ec6848f433c863d97fdd" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "request_reviews" ADD CONSTRAINT "FK_0a7fdedeed392f9c22c37077554" FOREIGN KEY ("request_id") REFERENCES "blood_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await db.query(
      `ALTER TABLE "request_reviews" ADD CONSTRAINT "FK_441dcd5def8d2487540b5477c8c" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    // History that can be edited is not history: the database itself refuses changes.
    await db.query(`CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Rows in % can only be added', TG_TABLE_NAME;
      END $$`);
    for (const table of ['inventory_transactions', 'audit_logs']) {
      await db.query(`CREATE TRIGGER ${table}_append_only
        BEFORE UPDATE OR DELETE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION refuse_change()`);
    }
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(
      `DROP TABLE "hospitals", "blood_inventory", "users", "patients", "donor_circles", "blood_requests", "stock_holds", "circle_members", "notifications", "push_subscriptions", "phone_verifications", "settings", "blocks", "hospital_staff", "abuse_reports", "audit_logs", "inventory_thresholds", "donation_camps", "request_responses", "donations", "inventory_transactions", "donor_profiles", "donor_locations", "camp_registrations", "request_notes", "request_reviews" CASCADE`,
    );
    await db.query('DROP FUNCTION refuse_change()');
    await db.query(
      `DROP TYPE "blood_group_enum", "component_type_enum", "role_enum", "urgency_enum", "request_status_enum", "hold_status_enum", "member_status_enum", "channel_enum", "notification_status_enum", "staff_status_enum", "report_reason_enum", "report_status_enum", "camp_status_enum", "response_status_enum", "ledger_type_enum", "gender_enum", "registration_status_enum"`,
    );
  }
}
