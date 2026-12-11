import type { CategoryOption } from './api'

const pad2 = (value: number) => String(value).padStart(2, '0')

export function isLeafCategory(item: CategoryOption): boolean {
  return item.isLeaf === true || item.level === 2 || Boolean(item.parentId)
}

export function formatBrowserDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const year = date.getFullYear()
  const month = pad2(date.getMonth() + 1)
  const day = pad2(date.getDate())
  const hour = pad2(date.getHours())
  const minute = pad2(date.getMinutes())
  const second = pad2(date.getSeconds())
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const totalMinutes = Math.abs(offsetMinutes)
  const offsetHour = Math.trunc(totalMinutes / 60)
  const offsetMinute = totalMinutes % 60
  const timezoneLabel = offsetMinute === 0 ? `GMT${sign}${offsetHour}` : `GMT${sign}${offsetHour}:${pad2(offsetMinute)}`
  return `${year}/${month}/${day} ${hour}:${minute}:${second} ${timezoneLabel}`
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

// Short record time for lists: today and yesterday read relative to the browser's date.
export function formatEntryTime(value: string, now = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0) return `今天 ${time}`
  if (days === 1) return `昨天 ${time}`
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}

const amountFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Draft amounts are decimal strings; anything that is not a positive number is not shown.
export function formatAmount(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? amountFormat.format(amount) : ''
}
