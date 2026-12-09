


ALTER TABLE notes ADD COLUMN height integer NULL;
ALTER TABLE notes ADD CONSTRAINT notes_height_check
    CHECK (height IS NULL OR height BETWEEN 40 AND 800);
