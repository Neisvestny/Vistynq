-- 0008: Лимиты размера ноды 40..400 по обеим осям (docs/data-model.md,
-- requirements FR-09): раньше ширина была 120..800, высота 40..800.
-- Сначала ужимаем существующие значения — иначе пересоздание чеков упадёт
-- на заметках шире 400.

UPDATE notes SET width = LEAST(GREATEST(width, 40), 400);
UPDATE notes SET height = LEAST(GREATEST(height, 40), 400) WHERE height IS NOT NULL;

ALTER TABLE notes DROP CONSTRAINT notes_width_check;
ALTER TABLE notes DROP CONSTRAINT notes_height_check;
ALTER TABLE notes ADD CONSTRAINT notes_width_check
    CHECK (width BETWEEN 40 AND 400);
ALTER TABLE notes ADD CONSTRAINT notes_height_check
    CHECK (height IS NULL OR height BETWEEN 40 AND 400);
