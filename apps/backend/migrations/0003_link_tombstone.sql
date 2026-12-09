


ALTER TABLE indirect_links
    DROP CONSTRAINT indirect_links_to_note_id_fkey;

ALTER TABLE indirect_links
    ADD CONSTRAINT indirect_links_to_note_id_fkey
    FOREIGN KEY (to_note_id) REFERENCES notes (id) ON DELETE SET NULL;


CREATE INDEX IF NOT EXISTS deleted_notes_canvas_id_idx ON deleted_notes (canvas_id);


CREATE INDEX IF NOT EXISTS invitations_resource_idx ON invitations (resource_type, resource_id);
