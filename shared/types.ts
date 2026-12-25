export interface Prices {
  input: number
  cache: number
  output: number
  write?: number
}
export interface Tier extends Prices {
  id: string
  name: string
  maxInput?: number
  minInput?: number
  effort?: string
  period?: 'peak' | 'offpeak'
}
export interface Model {
  id: string
  name: string
  provider: string
  enabled: boolean
  sort: number
  tiers: Tier[]
  source: string
  verifiedAt: string
  note: string
}
export interface Bookmark {
  id: string
  name: string
  rate: number
  hit: number
  exchange: number
  enabled: boolean
  sort: number
}
export interface Settings {
  title: string
  subtitle: string
  announcement: string
  explanation?: string
  defaultModel: string
  rate: number
  hit: number
  exchange: number
  inputK: number
  output: number
  presets: number[]
  showBookmarks: boolean
}
export interface SiteConfig {
  settings: Settings
  models: Model[]
  bookmarks: Bookmark[]
}
export interface Change {
  id: string
  modelId: string
  tierId: string
  before: Prices
  after: Prices
  source: string
}
export interface Preview {
  id: string
  changes: Change[]
  errors: string[]
  checkedAt: string
  checked: number
}
export interface HistoryEntry {
  id: string
  createdAt: string
  changes: Change[]
  rollbackOf?: string
}
export interface AdminConfig extends SiteConfig {
  history: HistoryEntry[]
}
