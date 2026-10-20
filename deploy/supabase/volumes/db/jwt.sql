-- Vendored from supabase/supabase docker/volumes/db/jwt.sql, 20 Oct 2026,
-- unmodified.
--
-- Sets the token lifetime as a database-level setting so SQL can see it. The
-- signing secret is deliberately NOT stored in the database by upstream; it
-- reaches the services through the environment only.

\set jwt_exp `echo "$JWT_EXP"`

ALTER DATABASE postgres SET "app.settings.jwt_exp" TO :'jwt_exp';
