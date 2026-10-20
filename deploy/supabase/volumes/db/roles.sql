-- Vendored from supabase/supabase docker/volumes/db/roles.sql, 20 Oct 2026.
--
-- The supabase/postgres image creates these roles itself; this only gives them
-- a password, which is what lets auth, rest and storage connect at all. If this
-- file is missing, Docker creates a directory in its place and the symptom is a
-- password-authentication failure in a container three hops away.
--
-- MODIFIED: upstream's line for supabase_functions_admin is removed.
--
-- That role is not created by the Postgres image -- it is created by
-- webhooks.sql, which is dropped here along with edge functions. Leaving the
-- line in makes psql abort the file at that point with `role
-- "supabase_functions_admin" does not exist`, and because it is the
-- second-to-last line, the one that never runs is supabase_storage_admin.
-- The symptom is the storage container crash-looping on "password
-- authentication failed" with nothing wrong with the password. Found by
-- running the stack, not by reading it.
--
-- pgbouncer stays: that role DOES exist in the base image, even though the
-- pooler is not deployed.

\set pgpass `echo "$POSTGRES_PASSWORD"`

ALTER USER authenticator WITH PASSWORD :'pgpass';
ALTER USER pgbouncer WITH PASSWORD :'pgpass';
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
ALTER USER supabase_storage_admin WITH PASSWORD :'pgpass';
