-- Customer emails (booking confirmation, "your barber is", cancellations)
-- go out in the language the customer booked in.
ALTER TABLE "Appointment" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'en';
