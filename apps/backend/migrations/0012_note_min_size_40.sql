-- 0012: минимум размера ноды 60 → 40 по обеим осям (docs/data-model.md,
-- requirements FR-09): 40 — минимальный бокс канваса, кегль заголовка
-- при этом упирается в MIN_FONT_PX (9px) и обрезается line-clamp.
-- Понижение нижней границы не требует правки данных: 0009 уже поднял
-- существующие width/height до ≥60. Применённые 0001–0011 не переписываем.

ALTER TABLE notes DROP CONSTRAINT notes_width_check;
ALTER TABLE notes DROP CONSTRAINT notes_height_check;
ALTER TABLE notes ADD CONSTRAINT notes_width_check
    CHECK (width BETWEEN 40 AND 400);
ALTER TABLE notes ADD CONSTRAINT notes_height_check
    CHECK (height IS NULL OR height BETWEEN 40 AND 400);
