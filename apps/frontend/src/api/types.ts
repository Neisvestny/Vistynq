export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details?: Record<string, string[]>
  }
}

export interface User {
  id: string
  email: string
  displayName: string
  avatarUrl?: string | null
  emailVerified: boolean
  pendingEmail?: string | null
}

export interface AccessTokenResponse {
  user?: User
  accessToken: string
  accessTokenExpiresIn: number
}

export type AccessLevel = 'private' | 'public'
export type AccessRole = 'owner' | 'editor' | 'viewer'
export type NoteVisibility = 'public' | 'private'
export type EdgeType = 'indirect'
export type InviteStatus = 'pending'
export type AttachmentKind = 'image' | 'avatar'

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
  noteCount?: number
}

export interface Tag {
  id: string
  name: string
  color: string
}

export type GraphTag = Tag

export interface GraphNode {
  id: string
  title: string
  importance: number
  isRelevant: boolean
  visibility?: NoteVisibility
  x: number
  y: number
  width: number
  height?: number | null
  deletedAt: string | null
  tags: string[]
  authorId: string
}

export interface GraphEdge {
  id: string
  type: EdgeType
  from: string
  to: string
}

export interface GraphResponse {
  canvas: Canvas
  nodes: GraphNode[]
  edges: GraphEdge[]
  tags: Tag[]
}

export interface Paginated<T> {
  items: T[]
  page: number
  perPage: number
  total: number
}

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
  height?: number | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface NoteDetail extends Note {
  bodyMd: string
  myRole: 'owner' | 'editor' | 'viewer' | 'author'
  attachments: Attachment[]
  authorDisplayName?: string | null
  authorAvatarUrl?: string | null
}

export interface SearchHit {
  id: string
  title: string
  importance: number
  matchedTag: string | null
}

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

export interface AccessEntry {
  userId: string | null
  email: string
  role: 'viewer' | 'editor'
  pending: boolean
  invitationId: string | null
}

export interface InviteRequest {
  email: string
  role: 'viewer' | 'editor'
}

export interface InviteResult {
  status: InviteStatus
}

export interface Invitation {
  id: string
  canvasId: string
  title: string
  role: 'viewer' | 'editor'
  invitedByName: string | null
  createdAt: string
}

export interface AcceptInvitationResult {
  canvasId: string
}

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
