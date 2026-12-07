/**
 * DTOs per docs/openapi.yaml. Shared API contract types.
 */

/** Error v formate docs/api.md: {error: {code, message, details?}} */
export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details?: Record<string, string[]>
  }
}

/** GET /auth/me and AccessTokenResponse element */
export interface User {
  id: string
  email: string
  displayName: string
  avatarUrl?: string | null
  emailVerified: boolean
  /** New email pending confirmation (PATCH /profile). */
  pendingEmail?: string | null
}

/** login/refresh response: access only in memory, refresh is httpOnly cookie */
export interface AccessTokenResponse {
  /** Required in login; may be absent in refresh - store must not overwrite user with undefined. */
  user?: User
  accessToken: string
  accessTokenExpiresIn: number
}

export type AccessLevel = 'private' | 'public'
export type AccessRole = 'owner' | 'editor' | 'viewer'
export type NoteVisibility = 'public' | 'private'
/** Прямые связи удалены (0010_drop_direct_links) — в графе только косвенные. */
export type EdgeType = 'indirect'
export type InviteStatus = 'pending'
export type AttachmentKind = 'image' | 'audio' | 'avatar'

/** docs/openapi.yaml → Canvas */
export interface Canvas {
  id: string
  title: string
  ownerId: string
  access: {
    level: AccessLevel
    publicSlug: string | null
    myRole: AccessRole
  }
  createdAt: string
  updatedAt?: string
  /** GET /canvases only: number of live notes available to user. */
  noteCount?: number
}

/** Canvas tag (Graph.tags, /tags). */
export interface Tag {
  id: string
  name: string
  color: string
}

/** Backward compatibility: alias for existing code. */
export type GraphTag = Tag

/** docs/openapi.yaml -> GraphNode (actual backend response). */
export interface GraphNode {
  id: string
  title: string
  importance: number
  isRelevant: boolean
  visibility?: NoteVisibility
  x: number
  y: number
  width: number
  /** Explicit height in px; null/absent = auto height by content. */
  height?: number | null
  deletedAt: string | null
  /** Note tag names (for display on node). */
  tags: string[]
  authorId: string
}

/** docs/openapi.yaml -> GraphEdge; only resolved links between visible nodes. */
export interface GraphEdge {
  id: string
  type: EdgeType
  from: string
  to: string
}

/** docs/openapi.yaml → Graph: GET /canvases/{id}/graph, /shared/canvases/{slug} */
export interface GraphResponse {
  canvas: Canvas
  nodes: GraphNode[]
  edges: GraphEdge[]
  tags: Tag[]
}

/** docs/openapi.yaml -> PageMeta: paginated lists (R19). */
export interface Paginated<T> {
  items: T[]
  page: number
  perPage: number
  total: number
}

/** docs/openapi.yaml → Note */
export interface Note {
  id: string
  canvasId: string
  authorId: string
  title: string
  importance: number
  isRelevant: boolean
  visibility: NoteVisibility
  tagIds: string[]
  x: number
  y: number
  width: number
  /** Explicit height in px; null = auto height by content. */
  height?: number | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

/** docs/openapi.yaml → NoteDetail */
export interface NoteDetail extends Note {
  bodyMd: string
  myRole: 'owner' | 'editor' | 'viewer' | 'author'
  attachments: Attachment[]
  /** Author display name; absent/null when the account no longer exists. */
  authorDisplayName?: string | null
  /** Presigned author avatar URL; absent when the author has no avatar. */
  authorAvatarUrl?: string | null
}

/** docs/openapi.yaml → SearchHit */
export interface SearchHit {
  id: string
  title: string
  importance: number
  matchedTag: string | null
}

/** docs/openapi.yaml -> Attachment */
export interface Attachment {
  id: string
  noteId: string | null
  kind: AttachmentKind
  filename: string
  mime: string
  sizeBytes: number
  width: number | null
  height: number | null
  url: string
}

/** docs/openapi.yaml → AccessEntry */
export interface AccessEntry {
  userId: string | null
  email: string
  role: 'viewer' | 'editor'
  pending: boolean
  invitationId: string | null
}

/** docs/openapi.yaml → InviteRequest */
export interface InviteRequest {
  email: string
  role: 'viewer' | 'editor'
}

/** docs/openapi.yaml → InviteResult */
export interface InviteResult {
  status: InviteStatus
}

/** docs/openapi.yaml → Invitation (GET /invitations) */
export interface Invitation {
  id: string
  canvasId: string
  title: string
  role: 'viewer' | 'editor'
  invitedByName: string | null
  createdAt: string
}

/** docs/openapi.yaml → AcceptInvitationResult */
export interface AcceptInvitationResult {
  canvasId: string
}

/** docs/openapi.yaml → RoleRequest */
export interface RoleRequest {
  role: 'viewer' | 'editor'
}

export interface CanvasAccessLevelResult {
  level: AccessLevel
  publicSlug: string | null
}

export interface AttachmentUrlResult {
  url: string
  expiresIn: number
}

export interface SharedNoteResponse {
  note: NoteDetail
  bodyHtml: string
}
