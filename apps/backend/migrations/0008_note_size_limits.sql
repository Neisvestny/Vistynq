


UPDATE notes SET width = LEAST(GREATEST(width, 40), 400);
UPDATE notes SET height = LEAST(GREATEST(height, 40), 400) WHERE height IS NOT NULL;

ALTER TABLE notes DROP CONSTRAINT notes_width_check;
ALTER TABLE notes DROP CONSTRAINT notes_height_check;
ALTER TABLE notes ADD CONSTRAINT notes_width_check
    CHECK (width BETWEEN 40 AND 400);
ALTER TABLE notes ADD CONSTRAINT notes_height_check
    CHECK (height IS NULL OR height BETWEEN 40 AND 400);
