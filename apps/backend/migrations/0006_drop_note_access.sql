


DELETE FROM invitations WHERE note_id IS NOT NULL;


ALTER TABLE invitations DROP CONSTRAINT invitations_target_check;
ALTER TABLE invitations ADD CONSTRAINT invitations_target_check
    CHECK (canvas_id IS NOT NULL);


ALTER TABLE invitations DROP COLUMN note_id;


DROP TABLE note_access;
