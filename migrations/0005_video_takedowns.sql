-- Temporary video takedowns (admins) while permanent deletion stays owner-only.
ALTER TABLE videos ADD COLUMN taken_down INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN taken_down_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN taken_down_by TEXT NOT NULL DEFAULT '';
