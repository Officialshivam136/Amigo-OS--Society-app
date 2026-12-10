-- Work cannot be confirmed, started, finished or closed without an approved quotation behind it.
ALTER TABLE service_bookings ADD CONSTRAINT bookings_work_needs_quote
  CHECK (status NOT IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'DISPUTED')
         OR approved_quotation_id IS NOT NULL);
