


UPDATE notes
SET is_relevant = false,
    deleted_at = NULL,
    updated_at = COALESCE(deleted_at, updated_at)
WHERE deleted_at IS NOT NULL;


ALTER TABLE indirect_links
    DROP CONSTRAINT indirect_links_to_note_id_fkey;

ALTER TABLE indirect_links
    ADD CONSTRAINT indirect_links_to_note_id_fkey
    FOREIGN KEY (to_note_id) REFERENCES notes (id) ON DELETE CASCADE;

DELETE FROM indirect_links WHERE deleted_target_id IS NOT NULL;


CREATE INDEX IF NOT EXISTS notes_canvas_active_updated_id_idx
    ON notes (canvas_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL AND is_relevant = true;

CREATE INDEX IF NOT EXISTS notes_canvas_archived_updated_id_idx
    ON notes (canvas_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL AND is_relevant = false;
