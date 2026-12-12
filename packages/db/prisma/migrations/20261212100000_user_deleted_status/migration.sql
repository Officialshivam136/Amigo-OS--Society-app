-- A person who asked us to delete their account. Their row stays (society records point at it) but holds no personal data.
ALTER TYPE "UserStatus" ADD VALUE 'DELETED';
