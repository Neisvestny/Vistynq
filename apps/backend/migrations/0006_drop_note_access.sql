-- 0006: отказ от персонального доступа к отдельным заметкам.
-- Остаётся только visibility: public|private (docs/data-model.md, requirements FR-19/FR-20).
-- Применённые 0001–0005 не переписываем.

-- 1) Инвайты на заметку: переживают отзыв доступа в момент выхода пользователя
--    (pending-строки ждают приглашения, которых больше не будет).
DELETE FROM invitations WHERE note_id IS NOT NULL;

-- 2) CHECK «ровно одна цель» сужается до канваса.
ALTER TABLE invitations DROP CONSTRAINT invitations_target_check;
ALTER TABLE invitations ADD CONSTRAINT invitations_target_check
    CHECK (canvas_id IS NOT NULL);

-- 3) Столбец note_id: FK, уникальный pending-индекс и колонка уходят вместе.
ALTER TABLE invitations DROP COLUMN note_id;

-- 4) Гранты на заметку и их индексы больше никем не используются.
DROP TABLE note_access;
