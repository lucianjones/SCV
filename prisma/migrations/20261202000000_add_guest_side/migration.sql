-- Whose side of the wedding a guest is on. Nullable and additive, so it is safe to apply before
-- deploying the code that reads it.
CREATE TYPE "GuestSide" AS ENUM ('BRIDE', 'GROOM');

ALTER TABLE "Guest" ADD COLUMN "side" "GuestSide";
