-- Barbers confirm the email that booking alerts are sent to.
ALTER TABLE "Barber" ADD COLUMN "alertEmailConfirmed" BOOLEAN NOT NULL DEFAULT false;
