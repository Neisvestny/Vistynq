


UPDATE notes SET width = GREATEST(width, 60);
UPDATE notes SET height = GREATEST(height, 60) WHERE height IS NOT NULL;

ALTER TABLE notes DROP CONSTRAINT notes_width_check;
ALTER TABLE notes DROP CONSTRAINT notes_height_check;
ALTER TABLE notes ADD CONSTRAINT notes_width_check
    CHECK (width BETWEEN 60 AND 400);
ALTER TABLE notes ADD CONSTRAINT notes_height_check
    CHECK (height IS NULL OR height BETWEEN 60 AND 400);
