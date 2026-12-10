-- Parking report kinds asked for by society offices: no-parking areas, slot disputes between
-- residents, and damage to vehicles. Added values only; existing reports are unchanged.
ALTER TYPE "ParkingCategory" ADD VALUE IF NOT EXISTS 'NO_PARKING_ZONE' BEFORE 'OTHER';
ALTER TYPE "ParkingCategory" ADD VALUE IF NOT EXISTS 'SLOT_DISPUTE' BEFORE 'OTHER';
ALTER TYPE "ParkingCategory" ADD VALUE IF NOT EXISTS 'VEHICLE_DAMAGE' BEFORE 'OTHER';
