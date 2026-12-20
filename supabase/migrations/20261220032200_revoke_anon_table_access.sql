-- Workspace data is never publicly readable or writable. Authenticated
-- access remains governed by existing grants and row-level security.
revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;

-- Keep future tables created by the migration owner private to anonymous API
-- clients unless a later migration explicitly grants access.
alter default privileges for role postgres in schema public
  revoke all on tables from anon;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon;
