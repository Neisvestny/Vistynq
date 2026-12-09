


ALTER TABLE users ADD COLUMN pending_email citext NULL;
CREATE UNIQUE INDEX users_pending_email_key ON users (pending_email) WHERE pending_email IS NOT NULL;


ALTER TABLE auth_tokens DROP CONSTRAINT auth_tokens_purpose_check;
ALTER TABLE auth_tokens ADD CONSTRAINT auth_tokens_purpose_check
    CHECK (purpose IN ('email_verify', 'email_change', 'password_reset'));


UPDATE canvases SET access_level = 'private', public_slug = NULL WHERE access_level = 'specific';
UPDATE canvases SET public_slug = NULL WHERE access_level = 'private' AND public_slug IS NOT NULL;


ALTER TABLE canvases DROP CONSTRAINT canvases_access_level_check;
UPDATE canvases
   SET access_level = 'public',
       public_slug = trim(both '-' from COALESCE(NULLIF(regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g'), ''), 'canvas'))
                     || '-' || left(md5(id::text), 8)
 WHERE access_level = 'public_link';


ALTER TABLE canvases ADD CONSTRAINT canvases_access_level_check
    CHECK (access_level IN ('private', 'public'));
ALTER TABLE canvases ADD CONSTRAINT canvases_public_slug_check
    CHECK ((access_level = 'public') = (public_slug IS NOT NULL));
ALTER TABLE canvases ADD CONSTRAINT canvases_title_len_check
    CHECK (char_length(title) <= 200);


UPDATE notes SET width = least(greatest(width, 120), 800) WHERE width < 120 OR width > 800;

ALTER TABLE notes ADD COLUMN visibility text NOT NULL DEFAULT 'public';
ALTER TABLE notes ADD CONSTRAINT notes_visibility_check
    CHECK (visibility IN ('public', 'private'));

ALTER TABLE notes ADD CONSTRAINT notes_title_len_check
    CHECK (char_length(title) <= 200);
ALTER TABLE notes ADD CONSTRAINT notes_width_check
    CHECK (width BETWEEN 120 AND 800);
CREATE INDEX notes_author_id_idx ON notes (author_id);


UPDATE tags SET color = '#7c3aed' WHERE color !~ '^#[0-9a-fA-F]{6}$';
ALTER TABLE tags ADD CONSTRAINT tags_name_len_check
    CHECK (char_length(name) <= 50);
ALTER TABLE tags ADD CONSTRAINT tags_color_check
    CHECK (color ~ '^#[0-9a-fA-F]{6}$');


DELETE FROM indirect_links a
    USING indirect_links b
 WHERE a.from_note_id = b.from_note_id
   AND a.raw_target = b.raw_target
   AND (a.created_at, a.id) > (b.created_at, b.id);

ALTER TABLE indirect_links ADD COLUMN link_label text NULL;

ALTER TABLE indirect_links ADD COLUMN deleted_target_id uuid NULL;
CREATE UNIQUE INDEX indirect_links_from_note_id_raw_target_key
    ON indirect_links (from_note_id, raw_target);


DELETE FROM deleted_notes dn
 WHERE NOT EXISTS (SELECT 1 FROM canvases c WHERE c.id = dn.canvas_id);
ALTER TABLE deleted_notes ALTER COLUMN canvas_id SET NOT NULL;
ALTER TABLE deleted_notes ADD CONSTRAINT deleted_notes_canvas_id_fkey
    FOREIGN KEY (canvas_id) REFERENCES canvases (id) ON DELETE CASCADE;


ALTER TABLE canvas_access ADD COLUMN granted_by uuid NULL
    REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE note_access ADD COLUMN granted_by uuid NULL
    REFERENCES users (id) ON DELETE SET NULL;


DELETE FROM invitations i
 WHERE (i.resource_type = 'canvas'
        AND NOT EXISTS (SELECT 1 FROM canvases c WHERE c.id = i.resource_id))
    OR (i.resource_type = 'note'
        AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = i.resource_id));


ALTER TABLE invitations ADD COLUMN canvas_id uuid NULL
    REFERENCES canvases (id) ON DELETE CASCADE;
ALTER TABLE invitations ADD COLUMN note_id uuid NULL
    REFERENCES notes (id) ON DELETE CASCADE;
UPDATE invitations SET canvas_id = resource_id WHERE resource_type = 'canvas';
UPDATE invitations SET note_id = resource_id WHERE resource_type = 'note';


DELETE FROM invitations a
    USING invitations b
 WHERE a.status = 'pending'
   AND b.status = 'pending'
   AND a.email = b.email
   AND a.id <> b.id
   AND ((a.canvas_id IS NOT NULL AND a.canvas_id = b.canvas_id)
        OR (a.note_id IS NOT NULL AND a.note_id = b.note_id))
   AND (a.created_at, a.id) > (b.created_at, b.id);


ALTER TABLE invitations DROP COLUMN resource_type;
ALTER TABLE invitations DROP COLUMN resource_id;
ALTER TABLE invitations DROP COLUMN token_hash;
ALTER TABLE invitations DROP COLUMN user_id;
ALTER TABLE invitations RENAME COLUMN responded_at TO resolved_at;


UPDATE invitations SET status = 'revoked' WHERE status NOT IN ('pending', 'accepted', 'revoked');
ALTER TABLE invitations DROP CONSTRAINT invitations_status_check;
ALTER TABLE invitations ADD CONSTRAINT invitations_status_check
    CHECK (status IN ('pending', 'accepted', 'revoked'));
ALTER TABLE invitations ADD CONSTRAINT invitations_target_check
    CHECK ((canvas_id IS NOT NULL) <> (note_id IS NOT NULL));
CREATE UNIQUE INDEX invitations_canvas_email_pending_key
    ON invitations (canvas_id, email) WHERE status = 'pending';
CREATE UNIQUE INDEX invitations_note_email_pending_key
    ON invitations (note_id, email) WHERE status = 'pending';


ALTER TABLE attachments DROP CONSTRAINT attachments_kind_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_kind_check
    CHECK (kind IN ('image', 'audio', 'avatar'));
ALTER TABLE attachments DROP CONSTRAINT attachments_note_id_fkey;
ALTER TABLE attachments ADD CONSTRAINT attachments_note_id_fkey
    FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE;
