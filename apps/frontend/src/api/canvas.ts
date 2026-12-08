import { request } from './http'
import type { Canvas, GraphResponse, Note, Paginated, SearchHit } from './types'

export interface CreateCanvasPayload {
  title: string
}

export interface UpdateCanvasPayload {
  title?: string
}

export interface CanvasListParams {
  page?: number
  perPage?: number
}

export interface CanvasSearchParams {
  q: string
  page?: number
  perPage?: number
}

export interface CanvasArchiveParams {
  page?: number
  perPage?: number
  q?: string
}

export interface PatchNodePositionPayload {
  x?: number
  y?: number
  width?: number
  height?: number
}

export const canvasApi = {
  list(params: CanvasListParams = {}): Promise<Paginated<Canvas>> {
    return request<Paginated<Canvas>>('/canvases', {
      query: { page: params.page, perPage: params.perPage },
    })
  },

  create(payload: CreateCanvasPayload): Promise<Canvas> {
    return request<Canvas>('/canvases', { method: 'POST', body: payload })
  },

  update(id: string, payload: UpdateCanvasPayload): Promise<Canvas> {
    return request<Canvas>(`/canvases/${id}`, { method: 'PATCH', body: payload })
  },

  remove(id: string): Promise<void> {
    return request<void>(`/canvases/${id}`, { method: 'DELETE' })
  },

  graph(id: string): Promise<GraphResponse> {
    return request<GraphResponse>(`/canvases/${id}/graph`)
  },

  patchNodePosition(
    canvasId: string,
    noteId: string,
    payload: PatchNodePositionPayload
  ): Promise<void> {
    return request<void>(`/canvases/${canvasId}/nodes/${noteId}`, {
      method: 'PATCH',
      body: payload,
    })
  },

  search(id: string, params: CanvasSearchParams): Promise<Paginated<SearchHit>> {
    return request<Paginated<SearchHit>>(`/canvases/${id}/search`, {
      query: { q: params.q, page: params.page, perPage: params.perPage },
    })
  },

  archive(id: string, params: CanvasArchiveParams = {}): Promise<Paginated<Note>> {
    return request<Paginated<Note>>(`/canvases/${id}/archive`, {
      query: { page: params.page, perPage: params.perPage, q: params.q },
    })
  },
}
