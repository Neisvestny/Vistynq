


CREATE INDEX IF NOT EXISTS canvases_created_at_id_idx
    ON canvases (created_at DESC, id DESC);


CREATE INDEX IF NOT EXISTS notes_canvas_live_updated_id_idx
    ON notes (canvas_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL;


CREATE INDEX IF NOT EXISTS notes_canvas_deleted_deleted_id_idx
    ON notes (canvas_id, deleted_at DESC, id DESC)
    WHERE deleted_at IS NOT NULL;
