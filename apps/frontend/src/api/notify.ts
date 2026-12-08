export type ToastStatus = 'error' | 'warning'

export interface NotifyOptions {
  title: string
  description?: string
  status: ToastStatus
}

type NotifyHandler = (options: NotifyOptions) => void

let handler: NotifyHandler | null = null

export function setNotifyHandler(fn: NotifyHandler | null): void {
  handler = fn
}

export function notify(options: NotifyOptions): void {
  handler?.(options)
}
