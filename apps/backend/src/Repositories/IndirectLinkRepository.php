<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

use PDO;
use Vistynq\Support\Database;

final class IndirectLinkRepository implements IndirectLinkRepositoryInterface
{
    public function __construct(private readonly Database $db)
    {
    }

    public function deleteForSource(string $fromNoteId): void
    {
        $stmt = $this->db->pdo()->prepare('DELETE FROM indirect_links WHERE from_note_id = :fromNoteId');
        $stmt->execute(['fromNoteId' => $fromNoteId]);
    }

    public function insert(string $fromNoteId, ?string $toNoteId, string $rawTarget, bool $resolved): void
    {
        $stmt = $this->db->pdo()->prepare(
            'INSERT INTO indirect_links (from_note_id, to_note_id, raw_target, resolved) VALUES (:from_note_id, :to_note_id, :raw_target, :resolved)'
        );
        $stmt->execute([
            'from_note_id' => $fromNoteId,
            'to_note_id' => $toNoteId,
            'raw_target' => $rawTarget,
            'resolved' => $resolved ? 'true' : 'false',
        ]);
    }

    /**
     * Permanent delete of a target: drop every wikilink pointing at it
     * (also legacy rows already detached via deleted_target_id). Called in the
     * same transaction as the note hard delete; the FK is ON DELETE CASCADE,
     * this is the explicit, deterministic cleanup.
     */
    public function deleteReferencesTo(string $toNoteId): void
    {
        $stmt = $this->db->pdo()->prepare(
            'DELETE FROM indirect_links WHERE to_note_id = :id OR deleted_target_id = :id'
        );
        $stmt->execute(['id' => $toNoteId]);
    }

    /**
     * Outgoing wikilinks of the given source notes. Only resolved links whose
     * target row still exists are meaningful; GraphService drops the rest.
     *
     * @param list<string> $fromNoteIds
     * @return list<array<string,mixed>>
     */
    public function findEdgesBySource(array $fromNoteIds): array
    {
        if ($fromNoteIds === []) {
            return [];
        }

        $in = implode(',', array_fill(0, count($fromNoteIds), '?'));
        $stmt = $this->db->pdo()->prepare(
            'SELECT id, from_note_id, to_note_id, raw_target, resolved'
            . " FROM indirect_links WHERE from_note_id IN ($in)"
        );
        $stmt->execute(array_values($fromNoteIds));

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }
}
