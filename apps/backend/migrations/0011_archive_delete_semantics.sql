-- 0011: archive/permanent-delete semantics.
--
-- Archive is now the single "hidden" state: is_relevant = false,
-- deleted_at stays NULL. Notes that were soft-deleted by the old "Deleted"
-- archive section become archived notes without data loss: body, tags,
-- position, attachments and wikilinks are untouched.
UPDATE notes
SET is_relevant = false,
    deleted_at = NULL,
    updated_at = COALESCE(deleted_at, updated_at)
WHERE deleted_at IS NOT NULL;

-- Permanent delete must remove incoming wikilinks together with the target
-- (no "removed" edge markers / link tombstones anymore). The old SET NULL
-- behaviour left dangling rows with deleted_target_id set.
ALTER TABLE indirect_links
    DROP CONSTRAINT indirect_links_to_note_id_fkey;

ALTER TABLE indirect_links
    ADD CONSTRAINT indirect_links_to_note_id_fkey
    FOREIGN KEY (to_note_id) REFERENCES notes (id) ON DELETE CASCADE;

DELETE FROM indirect_links WHERE deleted_target_id IS NOT NULL;

-- Active vs archived pagination inside a canvas (R19). The old
-- notes_canvas_live_updated_id_idx covers both states and stays in place for
-- backwards compatibility; these partial indexes are narrower.
CREATE INDEX IF NOT EXISTS notes_canvas_active_updated_id_idx
    ON notes (canvas_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL AND is_relevant = true;

CREATE INDEX IF NOT EXISTS notes_canvas_archived_updated_id_idx
    ON notes (canvas_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL AND is_relevant = false;
