-- 0007: Высота ноды заметки (docs/data-model.md).
-- NULL = высота по содержимому (поведение по умолчанию, как до миграции),
-- значение = фиксированная высота, заданная resize на канвасе
-- (docs/ui-ux.md §2, requirements FR-09). Диапазон 40..800 согласован
-- с клиентскими лимитами NoteNode.vue.

ALTER TABLE notes ADD COLUMN height integer NULL;
ALTER TABLE notes ADD CONSTRAINT notes_height_check
    CHECK (height IS NULL OR height BETWEEN 40 AND 800);
