<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch, type Directive } from 'vue'
import { ApiError, api, type BookOption, type CategoryOption, type Draft, type Entry, type ModelOption, type SecretStatus, type Settings, type SuiLoginResult, type SubmitPreview, type SubmitPreviewResult, type SyncedMetadata, type UpdateStatus } from './api'
import IntegrationSettings from './IntegrationSettings.vue'
import LedgerMetadata from './LedgerMetadata.vue'
import SuiLoginDialog from './SuiLoginDialog.vue'
import { copyTextToClipboard } from './clipboard'
import { formatAmount, formatBrowserDateTime, formatEntryTime, isLeafCategory } from './display'

type MessageKind = 'success' | 'info' | 'error'

const text = ref('')
const composerInput = ref<HTMLTextAreaElement | null>(null)
const entries = ref<Entry[]>([])
const manualOnly = ref(false)
const selected = ref<Entry | null>(null)
const editingEntry = ref<Entry | null>(null)
const draft = ref<Draft | null>(null)
const busy = ref(false)
const refreshBusy = ref(false)
const message = ref('')
const messageKind = ref<MessageKind>('info')
const settingsOpen = ref(false)
const settingsTab = ref<'general' | 'integrations'>('general')
const settingsBusy = ref(false)
const cleanupBusy = ref(false)
const settingsMessage = ref('')
const settingsMessageKind = ref<'success' | 'error' | 'info'>('info')
const deleteConfirmOpen = ref(false)
const basePrompt = ref('')
const basePromptOpen = ref(false)
const basePromptBusy = ref(false)
const basePromptMessage = ref('')
const debugEnabled = ref(false)
const appVersion = ref('读取中…')
const updateChecking = ref(false)
const updateInstalling = ref(false)
const updateInstallMessage = ref('')
const floatingFeedback = ref('')
const latestUpdateStatus = ref<UpdateStatus | null>(null)
const availableUpdate = computed(() => {
  const status = latestUpdateStatus.value
  return status?.updateAvailable ? { version: status.latestVersion, url: status.releaseUrl } : null
})
const submitPreviewData = ref<SubmitPreview | null>(null)
const submitPreviewBusy = ref(false)
const submitPreviewHeaders = ref('')
const submitPreviewResult = ref<SubmitPreviewResult | null>(null)
const submitFeedbackState = ref<'idle' | 'processing' | 'success' | 'error'>('idle')
const submitFeedbackError = ref('')
const detailElement = ref<HTMLElement | null>(null)
const detailClosing = ref(false)
const secretStatus = ref<SecretStatus>({ llm_api_key: false })
const interruptConfirmOpen = ref(false)
const resolveOpen = ref(false)
const resolveBusy = ref(false)
const resolveResult = ref<'committed' | 'rejected'>('committed')
const resolveNote = ref('')
const models = ref<ModelOption[]>([])
const modelCatalogUpdatedAt = ref('')
const modelQuery = ref('')
const modelPickerActive = ref(false)
const books = ref<BookOption[]>([])
const booksUpdatedAt = ref('')
const syncedMetadata = ref<SyncedMetadata | null>(null)
const settingsForm = reactive<Omit<Settings, 'server_public_url'>>({ sui_book_name: '', cleanup_retention_days: '7', llm_provider: 'openrouter', llm_base_url: '', llm_model: '', llm_prompt: '' })
const secretForm = reactive({ llm_api_key: '' })
const savedProvider = ref<Settings['llm_provider']>('openrouter')
const suiSessionIssues = {
  sui_session_not_configured: '请先登录随手记。',
  sui_session_expired: '随手记登录已失效，请重新登录。',
  sui_session_corrupted: '随手记会话不可用，请重新登录。',
}
type SuiSessionIssue = keyof typeof suiSessionIssues
const suiSessionState = ref<SuiSessionIssue | 'checking' | 'authenticated' | 'unavailable'>('checking')
const suiSessionChecking = ref(false)
const suiLoginOpen = ref(false)
const suiLoginRequired = computed(() => isSuiSessionIssue(suiSessionState.value))
const suiSessionLabel = computed(() => {
  const state = suiSessionState.value
  if (suiSessionChecking.value || state === 'checking') return '正在检查随手记登录状态…'
  if (state === 'authenticated') return '已登录随手记'
  if (state === 'unavailable') return '暂时无法检查随手记登录状态。'
  return suiSessionIssues[state]
})
let suiLoginGeneration = 0
let entriesLoaded = false
let refreshTimer: number | undefined
let floatingFeedbackTimer: number | undefined
let messageTimer: number | undefined
let updateStatusTimer: number | undefined
let updateInstallTimer: number | undefined
let updateMonitorStopped = false
let refreshInFlight = false

const cleanupRetentionOptions = [
  { value: '1', label: '1 天' },
  { value: '2', label: '2 天' },
  { value: '7', label: '7 天' },
  { value: '15', label: '15 天' },
  { value: '30', label: '30 天' },
  { value: '90', label: '90 天' },
  { value: '0', label: '永久' },
]

const stateLabels: Record<string, string> = {
  queued: '待解析',
  processing: '解析中',
  pending_submission: '待提交',
  needs_confirmation: '待人工确认',
  committing: '提交中',
  committed: '已入账',
  rejected: '提交失败',
  uncertain: '待核对',
}
const parseFailureCodes = new Set(['category_metadata_not_synced', 'category_metadata_book_mismatch', 'openrouter_not_configured', 'llm_not_configured', 'llm_config_invalid', 'llm_parse_failed', 'draft_encode_failed', 'invalid_draft', 'category_not_found', 'category_not_leaf', 'category_name_ambiguous', 'account_not_found', 'processing_cancelled', 'processing_timeout'])

function stateLabel(state: string): string {
  return stateLabels[state] ?? '未知状态'
}

function entryStateLabel(entry: Entry): string {
  if (entry.bookId) {
    if (entry.state === 'queued') return '待校验'
    if (entry.state === 'processing') return '校验中'
  } else if (entry.state === 'rejected' && entry.errorCode && parseFailureCodes.has(entry.errorCode)) {
    return '解析失败'
  }
  return stateLabel(entry.state)
}

function stateClass(state: string): string {
  return `state-${state}`
}

function isBackgroundState(state: string): boolean {
  return ['queued', 'processing', 'committing'].includes(state)
}

function canEditEntryState(state: string): boolean {
  return !['queued', 'processing', 'committing', 'committed', 'uncertain'].includes(state)
}

const selectedState = computed(() => selected.value?.state ?? '')
const selectedStateLabel = computed(() => selected.value ? entryStateLabel(selected.value) : stateLabel(selectedState.value))
const interruptLabel = computed(() => selected.value?.bookId ? '中断校验' : '中断解析')
const manualStates: string[] = ['pending_submission', 'needs_confirmation', 'rejected', 'uncertain']
const visibleEntries = computed(() => manualOnly.value ? entries.value.filter(entry => manualStates.includes(entry.state)) : entries.value)
const pendingCount = computed(() => entries.value.filter(entry => manualStates.includes(entry.state)).length)
const entryRows = computed(() => visibleEntries.value.map(entry => {
  const parsed = parseDraft(entry.draftJson)
  return {
    entry,
    amount: formatAmount(parsed.amount),
    income: parsed.type === 'income',
    category: typeof parsed.categoryName === 'string' ? parsed.categoryName.split('/').pop()?.trim() ?? '' : '',
    time: formatEntryTime(entry.createdAt),
  }
}))
const canEditOriginal = computed(() => Boolean(selected.value && !selected.value.bookId && canEditEntryState(selected.value.state)))
const selectedMeta = computed(() => selected.value ? [entrySourceLabel(selected.value), formatEntryTime(selected.value.createdAt)].filter(Boolean).join(' · ') : '')
const submitShortcut = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent) ? '⌘' : 'Ctrl'
const editing = computed(() => editingEntry.value !== null)
const modelMatches = computed(() => {
  const query = modelQuery.value.trim().toLocaleLowerCase()
  const isCurrentValue = modelPickerActive.value && query === settingsForm.llm_model.trim().toLocaleLowerCase()
  if (!query || isCurrentValue) return models.value.slice(0, 50)
  return models.value.filter(model => `${model.name} ${model.id}`.toLocaleLowerCase().includes(query)).slice(0, 50)
})
const modelInput = computed({
  get: () => modelPickerActive.value ? modelQuery.value : settingsForm.llm_model,
  set: (value: string) => { modelPickerActive.value = true; modelQuery.value = value },
})
const ledgerReady = computed(() => {
  const metadata = syncedMetadata.value
  const bookName = settingsForm.sui_book_name.trim()
  return Boolean(metadata && bookName && metadata.currentBook.name.trim() === bookName)
})
const composerHint = computed(() => {
  if (editing.value) return `正在修改记录 #${editingEntry.value?.id}；提交后会重新进入后台解析`
  if (ledgerReady.value) return `提交后先保存为待解析，后台按“${syncedMetadata.value?.currentBook.name}”的账本资料处理`
  return '提交后会先保存为待解析；后台解析需要当前账簿分类资料'
})
const suiSessionTone = computed(() => {
  const state = suiSessionState.value
  if (suiSessionChecking.value || state === 'checking' || state === 'unavailable') return 'muted'
  return state === 'authenticated' ? 'success' : 'warning'
})
const categoryOptions = computed(() => {
  if (!draft.value || !syncedMetadata.value) return []
  const items = draft.value.type === 'income' ? syncedMetadata.value.categories.income : syncedMetadata.value.categories.expense
  return items.filter(isLeafCategory)
})
const selectedCategoryKnown = computed(() => {
  const name = draft.value?.categoryName?.trim()
  return Boolean(name && categoryOptions.value.some(item => name === item.name.trim() || name === categoryLabel(item)))
})
const categoryReady = computed(() => selectedCategoryKnown.value)
const amountValid = computed(() => {
  const amount = String(draft.value?.amount ?? '').trim()
  return /^[0-9]+(?:\.[0-9]{1,2})?$/.test(amount) && Number(amount) > 0
})
const requiredFieldsReady = computed(() => {
  const currentDraft = draft.value
  const date = currentDraft?.date?.trim() ?? ''
  const accountName = currentDraft?.accountName?.trim() ?? ''
  if (!currentDraft || !date || !amountValid.value || !accountName || !categoryReady.value) return false
  return Boolean(syncedMetadata.value?.accounts.some(item => item.name.trim() === accountName))
})
const submitPreviewResultText = computed(() => submitPreviewResult.value ? JSON.stringify(submitPreviewResult.value, null, 2) : '')

watch(draft, () => {
  submitPreviewData.value = null
  submitPreviewResult.value = null
  submitPreviewHeaders.value = ''
}, { deep: true })

function categoryLabel(item: CategoryOption): string {
  return item.parentName ? `${item.parentName} / ${item.name}` : item.name
}

// List rows only summarize drafts, so unreadable JSON simply shows no summary.
function parseDraft(draftJson: string): Partial<Draft> {
  try {
    const parsed: unknown = JSON.parse(draftJson)
    return parsed && typeof parsed === 'object' ? parsed as Partial<Draft> : {}
  } catch {
    return {}
  }
}

const sourceLabels: Record<string, string> = { web: '网页', 'ios-shortcut': '快捷指令', structured: '接口' }

function entrySourceLabel(entry: Entry): string {
  return `来自${sourceLabels[entry.source] ?? entry.source}`
}

// Errors stay until dismissed or replaced; other results fade after a short read.
function notify(kind: MessageKind, text: string) {
  window.clearTimeout(messageTimer)
  messageKind.value = kind
  message.value = text
  if (kind !== 'error') messageTimer = window.setTimeout(clearMessage, 6000)
}

function clearMessage() {
  window.clearTimeout(messageTimer)
  message.value = ''
}

// Moves keyboard focus into a dialog when it opens.
const vFocus: Directive<HTMLElement> = { mounted: element => element.focus() }

function openSettings() {
  settingsTab.value = 'general'
  settingsOpen.value = true
}

function notifySync(kind: 'success' | 'error', text: string) {
  settingsMessageKind.value = kind
  settingsMessage.value = text
}

function isSuiSessionIssue(code?: string): code is SuiSessionIssue {
  return !!code && Object.hasOwn(suiSessionIssues, code)
}

function noteSuiSessionError(error: unknown) {
  if (error instanceof ApiError && isSuiSessionIssue(error.code)) suiSessionState.value = error.code
}

async function checkSuiSession() {
  if (suiSessionChecking.value || suiLoginOpen.value) return
  suiSessionChecking.value = true
  try {
    await api.suiSession()
    suiSessionState.value = 'authenticated'
  } catch (error) {
    suiSessionState.value = error instanceof ApiError && isSuiSessionIssue(error.code) ? error.code : 'unavailable'
  } finally {
    suiSessionChecking.value = false
  }
}

function onSuiLogin(result: SuiLoginResult) {
  suiLoginGeneration++
  closeSubmitPreview()
  suiLoginOpen.value = false
  suiSessionState.value = 'authenticated'
  books.value = result.books
  booksUpdatedAt.value = result.updatedAt
  if (submitFeedbackState.value === 'error' && isSuiSessionIssue(selected.value?.errorCode)) {
    submitFeedbackState.value = 'idle'
  }
  const feedback = ['已登录随手记。']
  if (!result.metadataReady) {
    syncedMetadata.value = null
    basePromptOpen.value = false
    basePrompt.value = ''
    openSettings()
  }
  if (!result.updatedAt) {
    openSettings()
    feedback.push('账簿列表尚未写入本地，请手动同步列表。')
  }
  if (settingsOpen.value) notifySync(result.updatedAt ? 'success' : 'error', feedback.join(''))
  else showFloatingFeedback(feedback.join(''))
}

async function refresh() {
  if (refreshInFlight || document.visibilityState !== 'visible') return
  refreshInFlight = true
  try {
    const result = await api.listEntries()
    if (entriesLoaded && suiSessionState.value === 'authenticated') {
      const previousVersions = new Map(entries.value.map(entry => [entry.id, entry.version]))
      if (result.entries.some(entry => isSuiSessionIssue(entry.errorCode) && previousVersions.get(entry.id) !== entry.version)) {
        void checkSuiSession()
      }
    }
    entriesLoaded = true
    entries.value = result.entries
    if (selected.value && !busy.value) {
      const latest = result.entries.find(entry => entry.id === selected.value?.id)
      const shouldSyncSelected = isBackgroundState(selected.value.state) || latest?.state !== selected.value.state || selected.value.state === 'uncertain'
      if (latest && shouldSyncSelected && (latest.state !== selected.value.state || latest.version !== selected.value.version || latest.draftJson !== selected.value.draftJson)) {
        openEntry(latest)
      }
    }
  } finally {
    refreshInFlight = false
  }
}

function startRefreshTimer() {
  if (refreshTimer !== undefined) return
  refreshTimer = window.setInterval(() => { void refresh().catch(() => {}) }, 3000)
}

function stopRefreshTimer() {
  if (refreshTimer !== undefined) {
    window.clearInterval(refreshTimer)
    refreshTimer = undefined
  }
}

async function refreshAndReconcile() {
  if (refreshBusy.value) return
  refreshBusy.value = true
  try {
    await refresh()
    if (!entries.value.some(entry => entry.state === 'uncertain')) {
      clearMessage()
      showFloatingFeedback('记录列表已刷新。')
      return
    }
    const result = await api.reconcileUncertain()
    await refresh()
    const details = [`已核对 ${result.checked} 条`, `自动确认 ${result.committed} 条`]
    if (result.needsConfirmation) details.push(`${result.needsConfirmation} 条转为待人工确认`)
    if (result.errors) {
      details.push(`${result.errors} 条暂时无法核对`)
      void checkSuiSession()
    }
    notify(result.errors ? 'error' : 'success', `${details.join('，')}。`)
  } catch (error) {
    notify('error', error instanceof Error ? error.message : '刷新或核对记录失败')
  } finally { refreshBusy.value = false }
}

async function loadBooks() {
  const result = await api.listBooks()
  books.value = result.books
  booksUpdatedAt.value = result.updatedAt ?? ''
}

async function loadModels() {
  const result = await api.llmModels()
  models.value = result.models
  modelCatalogUpdatedAt.value = result.fetchedAt
}

async function loadDebugStatus() {
  try {
    const result = await api.debugStatus()
    debugEnabled.value = result.enabled
  } catch {
    debugEnabled.value = false
  }
}

async function loadVersion() {
  try {
    const result = await api.health()
    appVersion.value = result.version || '读取失败'
  } catch {
    appVersion.value = '读取失败'
  }
}

function applyUpdateStatus(status: UpdateStatus) {
  const previousCheck = latestUpdateStatus.value?.checkedAt
  if (previousCheck && (!status.checkedAt || Date.parse(status.checkedAt) < Date.parse(previousCheck))) return
  latestUpdateStatus.value = status
  if (status.updating && !updateInstalling.value && !updateMonitorStopped) {
    updateInstallMessage.value = ''
    monitorUpdate(status.updatingVersion)
  }
}

async function loadUpdateStatus() {
  if (document.visibilityState !== 'visible') return
  try {
    applyUpdateStatus(await api.updateStatus())
  } catch (error) {
    console.warn('读取更新检查结果失败', error)
  }
}

function showFloatingFeedback(text: string) {
  window.clearTimeout(floatingFeedbackTimer)
  floatingFeedback.value = text
  floatingFeedbackTimer = window.setTimeout(() => { floatingFeedback.value = '' }, 4000)
}

async function checkUpdate() {
  if (updateChecking.value || updateInstalling.value) return
  updateChecking.value = true
  try {
    const result = await api.checkUpdate()
    appVersion.value = result.currentVersion
    applyUpdateStatus(result)
    if (!result.updateAvailable) showFloatingFeedback('已是最新版本')
  } catch (error) {
    showFloatingFeedback(error instanceof Error ? error.message : '检查更新失败，请稍后重试')
  } finally {
    updateChecking.value = false
  }
}

function monitorUpdate(version: string) {
  updateInstalling.value = true
  const deadline = Date.now() + 15 * 60_000
  async function poll() {
    if (updateMonitorStopped) return
    try {
      const health = await api.health(AbortSignal.timeout(5000))
      if (updateMonitorStopped) return
      if (health.version === version) {
        window.location.reload()
        return
      }
      const status = await api.updateStatus(AbortSignal.timeout(5000))
      if (updateMonitorStopped) return
      applyUpdateStatus(status)
      if (status.updateError) {
        updateInstallMessage.value = status.updateError
        updateInstalling.value = false
        return
      }
    } catch (error) {
      console.warn('等待更新后的服务恢复', error)
    }
    if (updateMonitorStopped) return
    if (Date.now() >= deadline) {
      updateInstallMessage.value = '尚未确认新版本启动，请检查服务状态；可运行 sui-copilot update 完成更新或重启。'
      updateInstalling.value = false
      return
    }
    updateInstallTimer = window.setTimeout(poll, 2000)
  }
  updateInstallTimer = window.setTimeout(poll, 2000)
}

async function installUpdate() {
  const update = availableUpdate.value
  if (!update || updateInstalling.value || !latestUpdateStatus.value?.canAutoUpdate) return
  updateInstalling.value = true
  updateInstallMessage.value = ''
  try {
    applyUpdateStatus(await api.installUpdate(update.version))
    monitorUpdate(update.version)
  } catch (error) {
    updateInstallMessage.value = error instanceof Error ? error.message : '启动更新失败，请稍后重试'
    updateInstalling.value = false
    void loadUpdateStatus()
  }
}

async function loadSettings() {
  const result = await api.getSettings()
  Object.assign(settingsForm, {
    sui_book_name: result.settings.sui_book_name,
    cleanup_retention_days: result.settings.cleanup_retention_days,
    llm_provider: result.settings.llm_provider,
    llm_base_url: result.settings.llm_base_url,
    llm_model: result.settings.llm_model,
    llm_prompt: result.settings.llm_prompt,
  })
  savedProvider.value = result.settings.llm_provider
  secretStatus.value = result.secrets
}

const providerLabel = computed(() => {
  if (settingsForm.llm_provider === 'openai') return 'OpenAI'
  if (settingsForm.llm_provider === 'custom') return '自定义模型服务'
  return 'OpenRouter'
})
const customProvider = computed(() => settingsForm.llm_provider === 'custom')
const providerBaseURL = computed(() => settingsForm.llm_provider === 'openai'
  ? 'https://api.openai.com/v1'
  : 'https://openrouter.ai/api/v1')

function changeProvider() {
  models.value = []
  modelCatalogUpdatedAt.value = ''
  modelPickerActive.value = false
  modelQuery.value = ''
  if (settingsForm.llm_provider === 'openai' && (!settingsForm.llm_model || settingsForm.llm_model.startsWith('openai/'))) {
    settingsForm.llm_model = 'gpt-4o-mini'
  } else if (settingsForm.llm_provider === 'openrouter' && (!settingsForm.llm_model || settingsForm.llm_model === 'gpt-4o-mini')) {
    settingsForm.llm_model = 'openai/gpt-4o-mini'
  } else if (settingsForm.llm_provider === 'custom' && (settingsForm.llm_model === 'gpt-4o-mini' || settingsForm.llm_model === 'openai/gpt-4o-mini')) {
    settingsForm.llm_model = ''
  }
  settingsMessageKind.value = 'info'
  settingsMessage.value = `已切换为${providerLabel.value}，保存时请输入该服务商的 API Key。`
}

async function saveSettings(): Promise<boolean> {
  settingsBusy.value = true
  settingsMessageKind.value = 'info'
  settingsMessage.value = ''
  try {
    if (settingsForm.llm_provider !== savedProvider.value && !secretForm.llm_api_key.trim()) {
      settingsMessageKind.value = 'error'
      settingsMessage.value = '切换模型服务商时必须输入新的 API Key'
      return false
    }
    const values: Record<string, string> = {
      sui_book_name: settingsForm.sui_book_name,
      cleanup_retention_days: settingsForm.cleanup_retention_days,
      llm_provider: settingsForm.llm_provider,
      llm_base_url: settingsForm.llm_base_url,
      llm_model: settingsForm.llm_model,
      llm_prompt: settingsForm.llm_prompt,
    }
    if (secretForm.llm_api_key.trim()) values.llm_api_key = secretForm.llm_api_key.trim()
    const result = await api.updateSettings(values)
    Object.assign(settingsForm, {
      sui_book_name: result.settings.sui_book_name,
      cleanup_retention_days: result.settings.cleanup_retention_days,
      llm_provider: result.settings.llm_provider,
      llm_base_url: result.settings.llm_base_url,
      llm_model: result.settings.llm_model,
      llm_prompt: result.settings.llm_prompt,
    })
    savedProvider.value = result.settings.llm_provider
    secretStatus.value = result.secrets
    secretForm.llm_api_key = ''
    modelPickerActive.value = false
    modelQuery.value = ''
    settingsMessage.value = '配置已保存；敏感字段不会回显。'
    return true
  } catch (error) { settingsMessage.value = error instanceof Error ? error.message : '保存配置失败'; return false } finally { settingsBusy.value = false }
}

async function cleanupEntries() {
  if (cleanupBusy.value || settingsBusy.value) return
  cleanupBusy.value = true
  settingsMessageKind.value = 'info'
  settingsMessage.value = ''
  try {
    const result = await api.cleanupEntries()
    settingsMessageKind.value = 'success'
    const policy = result.retentionDays === 0 ? '永久保留' : `超过 ${result.retentionDays} 天`
    settingsMessage.value = `已按“${policy}”清理 ${result.deleted} 条已入账记录，并完成 SQLite VACUUM。`
  } catch (error) {
    settingsMessageKind.value = 'error'
    settingsMessage.value = error instanceof Error ? error.message : '手动清理失败'
  } finally { cleanupBusy.value = false }
}

async function refreshModels() {
  if (!await saveSettings()) return
  settingsBusy.value = true
  settingsMessageKind.value = 'info'
  settingsMessage.value = ''
  try {
    const result = await api.syncLLMModels()
    models.value = result.models
    modelCatalogUpdatedAt.value = result.fetchedAt
    settingsMessage.value = `已同步 ${result.models.length} 个${providerLabel.value}模型并保存到本地。`
  } catch (error) { settingsMessage.value = error instanceof Error ? error.message : '同步模型列表失败' } finally { settingsBusy.value = false }
}

async function toggleBasePrompt() {
  if (basePromptOpen.value) {
    basePromptOpen.value = false
    return
  }
  basePromptBusy.value = true
  basePromptMessage.value = ''
  try {
    const result = await api.llmPrompt()
    basePrompt.value = result.prompt
    basePromptOpen.value = true
  } catch (error) {
    basePromptMessage.value = error instanceof Error ? error.message : '读取基础 prompt 失败'
  } finally { basePromptBusy.value = false }
}

function chooseModel(model: ModelOption) {
  settingsForm.llm_model = model.id
  modelPickerActive.value = false
  modelQuery.value = ''
  settingsMessageKind.value = 'info'
  settingsMessage.value = `已选择模型：${model.name || model.id}`
}

function beginModelSearch() {
  if (!modelPickerActive.value) {
    modelPickerActive.value = true
    modelQuery.value = settingsForm.llm_model
  }
}

function closeModelSearch() {
  window.setTimeout(() => {
    if (modelQuery.value.trim()) settingsForm.llm_model = modelQuery.value.trim()
    modelPickerActive.value = false
    modelQuery.value = ''
  }, 150)
}

async function syncBooks() {
  if (!await saveSettings()) {
    notifySync('error', settingsMessage.value || '同步账簿失败')
    return
  }
  settingsBusy.value = true
  settingsMessage.value = ''
  try {
    const result = await api.syncBooks()
    books.value = result.books
    booksUpdatedAt.value = result.updatedAt ?? ''
    const text = `已同步 ${result.books.length} 个账簿并保存到本地；当前会话账簿：${result.currentBookName}。分类尚未自动同步，请选择账簿后手动点击“同步当前账簿分类”。`
    notifySync('success', text)
  } catch (error) {
    noteSuiSessionError(error)
    const text = error instanceof Error ? error.message : '同步账簿失败'
    notifySync('error', text)
  } finally { settingsBusy.value = false }
}

function selectBook() {
  syncedMetadata.value = null
  basePromptOpen.value = false
  basePrompt.value = ''
  settingsMessageKind.value = 'info'
  settingsMessage.value = settingsForm.sui_book_name ? `已选择“${settingsForm.sui_book_name}”，请点击“同步当前账簿分类”。` : ''
}

async function syncSelectedBook() {
  if (!settingsForm.sui_book_name) return
  if (!await saveSettings()) {
    notifySync('error', settingsMessage.value || '同步分类失败')
    return
  }
  settingsBusy.value = true
  settingsMessage.value = ''
  try {
    const result = await api.syncBook(settingsForm.sui_book_name)
    syncedMetadata.value = result.metadata
    basePromptOpen.value = false
    basePrompt.value = ''
    const text = `已同步“${settingsForm.sui_book_name}”的分类：支出 ${result.metadata.categories.expense.length} 个，收入 ${result.metadata.categories.income.length} 个。`
    notifySync('success', text)
  } catch (error) {
    noteSuiSessionError(error)
    const text = error instanceof Error ? error.message : '同步分类失败'
    notifySync('error', text)
  } finally { settingsBusy.value = false }
}

async function loadMetadata() {
  const generation = suiLoginGeneration
  const result = await api.getMetadata()
  if (generation !== suiLoginGeneration) return
  if (result.metadata && settingsForm.sui_book_name.trim() && result.metadata.currentBook.name.trim() === settingsForm.sui_book_name.trim()) {
    syncedMetadata.value = result.metadata
  }
}

function isMobileViewport(): boolean {
  return window.innerWidth <= 760 || document.documentElement.clientWidth <= 760 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
}

async function submit() {
  const inputText = text.value.trim()
  if (!inputText || busy.value) return
  busy.value = true
  clearMessage()
  try {
    const target = editingEntry.value
    const result = target ? await api.reparse(target, inputText) : await api.ingest(inputText)
    text.value = ''
    editingEntry.value = null
    if (target || !isMobileViewport()) openEntry(result.entry)
    else closeEntryDetail()
    const successMessage = target ? `记录 #${target.id} 已提交重新解析，当前为待解析状态` : '记录已提交，当前为待解析状态；后台会自动解析并记账'
    try {
      await refresh()
      notify('success', `${successMessage}。`)
    } catch {
      notify('info', `${successMessage}，但记录列表刷新失败，页面会继续自动重试。`)
    }
  } catch (error) { notify('error', error instanceof Error ? error.message : '提交失败') } finally { busy.value = false }
}

async function editEntry(entry: Entry) {
  if (entry.bookId) {
    openEntry(entry)
    return
  }
  if (!canEditEntryState(entry.state)) {
    const copied = await copyTextToClipboard(entry.inputText)
    if (copied) notify('info', '当前流程不可覆盖；已将草稿复制到剪贴板。')
    else notify('error', '当前流程不可覆盖；复制草稿失败，请手动新建一笔。')
    return
  }
  editingEntry.value = entry
  text.value = entry.inputText
  notify('info', `已载入记录 #${entry.id}，修改后点击“提交”将重新进入后台解析。`)
  window.scrollTo({ top: 0, behavior: 'smooth' })
  await nextTick()
  composerInput.value?.focus({ preventScroll: true })
}

function editSelectedText() {
  const entry = selected.value
  if (!entry) return
  // The mobile editor covers the composer, so return to it before loading the text.
  if (isMobileViewport()) closeEntryDetail()
  void editEntry(entry)
}

function exitEdit() {
  editingEntry.value = null
  text.value = ''
  clearMessage()
}

function openEntry(entry: Entry) {
  selected.value = entry
  submitPreviewData.value = null
  if (isBackgroundState(entry.state) && entry.state !== 'committing') {
    draft.value = null
    return
  }
  try {
    const parsed = JSON.parse(entry.draftJson) as Partial<Draft>
    draft.value = normalizeDraftForEditor(parsed)
  } catch { draft.value = emptyDraft() }
}

function closeEntryDetail() {
  submitFeedbackState.value = 'idle'
  submitFeedbackError.value = ''
  selected.value = null
  draft.value = null
  submitPreviewData.value = null
  submitPreviewResult.value = null
}

function emptyDraft(): Draft {
  return { type: 'expense', date: '', amount: '', categoryName: '', accountName: '', storeName: '', projectName: '', memberName: '', memo: '', confidence: 0, needsConfirmation: true }
}

function normalizeDraftForEditor(parsed: Partial<Draft>): Draft {
  const fallback = emptyDraft()
  const normalized: Draft = {
    type: parsed.type === 'income' ? 'income' : fallback.type,
    date: typeof parsed.date === 'string' ? parsed.date : fallback.date,
    amount: typeof parsed.amount === 'string' ? parsed.amount : fallback.amount,
    categoryName: typeof parsed.categoryName === 'string' ? parsed.categoryName : fallback.categoryName,
    accountName: typeof parsed.accountName === 'string' ? parsed.accountName : fallback.accountName,
    storeName: typeof parsed.storeName === 'string' ? parsed.storeName : fallback.storeName,
    projectName: typeof parsed.projectName === 'string' ? parsed.projectName : fallback.projectName,
    memberName: typeof parsed.memberName === 'string' ? parsed.memberName : fallback.memberName,
    memo: typeof parsed.memo === 'string' ? parsed.memo : fallback.memo,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : fallback.confidence,
    needsConfirmation: parsed.needsConfirmation === true,
  }
  if (!normalized.accountName && syncedMetadata.value?.accounts[0]) normalized.accountName = syncedMetadata.value.accounts[0].name
  return normalized
}

function wait(milliseconds: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds))
}

async function saveDraft() {
  if (!selected.value || !draft.value) return
  busy.value = true
  try {
    const result = await api.update(selected.value, draft.value)
    closeEntryDetail()
    try {
      await refresh()
      notify('success', `记录 #${result.entry.id} 的草稿已保存`)
    } catch {
      notify('info', `记录 #${result.entry.id} 的草稿已保存，但记录列表刷新失败，页面会继续自动重试。`)
    }
  } catch (error) { notify('error', error instanceof Error ? error.message : '保存失败') } finally { busy.value = false }
}

async function saveAndConfirm() {
  if (!selected.value || !draft.value || busy.value) return
  if (debugEnabled.value) {
    notify('info', 'Debug 模式下请先保存草稿并点击“提交预览”，确认参数后再继续。')
    return
  }
  if (!requiredFieldsReady.value) {
    notify('error', '处理前必须填写时间、金额、分类和账户；其他字段可以留空。')
    return
  }
  busy.value = true
  submitFeedbackError.value = ''
  submitFeedbackState.value = 'processing'
  detailClosing.value = false
  detailElement.value?.scrollTo({ top: 0 })
  try {
    const saved = await api.update(selected.value, draft.value)
    openEntry(saved.entry)
    const result = await api.confirm(saved.entry)
    openEntry(result.entry)
    if (result.entry.state !== 'committed') {
      if (isSuiSessionIssue(result.entry.errorCode)) suiSessionState.value = result.entry.errorCode
      submitFeedbackError.value = result.entry.state === 'uncertain'
        ? '提交结果不确定，请先核对随手记流水，不要自动重试。'
        : result.entry.errorMessage || '随手记拒绝了提交，已保存为待处理。'
      submitFeedbackState.value = 'error'
      try { await refresh() } catch { /* The entry state is already visible locally. */ }
      return
    }
    try { await refresh() } catch { /* A successful submit should not be shown as a failed submit. */ }
    submitFeedbackState.value = 'success'
    await wait(900)
    detailClosing.value = true
    await wait(260)
    closeEntryDetail()
    detailClosing.value = false
    submitFeedbackState.value = 'idle'
    notify('success', `已入账${result.result?.id ? `（随手记记录 ${result.result.id}）` : ''}`)
  } catch (error) {
    submitFeedbackState.value = 'error'
    detailClosing.value = false
    submitFeedbackError.value = error instanceof Error ? error.message : '保存并提交失败'
  } finally { busy.value = false }
}

async function reparse() {
  if (!selected.value) return
  busy.value = true
  clearMessage()
  try {
    const result = await api.reparse(selected.value)
    openEntry(result.entry)
    await refresh()
    notify('success', '已按当前账簿资料和解析提示重新生成草稿，请核对后确认。')
  } catch (error) { notify('error', error instanceof Error ? error.message : '重新解析失败') } finally { busy.value = false }
}

async function interruptProcessing() {
  if (!selected.value || selectedState.value !== 'processing' || busy.value) return
  interruptConfirmOpen.value = true
}

function closeInterruptConfirm() {
  if (!busy.value) interruptConfirmOpen.value = false
}

function openResolve(result: 'committed' | 'rejected') {
  if (!selected.value || selectedState.value !== 'uncertain' || busy.value) return
  resolveResult.value = result
  resolveNote.value = ''
  resolveOpen.value = true
}

function closeResolve() {
  if (!resolveBusy.value) resolveOpen.value = false
}

async function confirmResolve() {
  if (!selected.value || selectedState.value !== 'uncertain' || resolveBusy.value) return
  resolveBusy.value = true
  clearMessage()
  try {
    const result = await api.resolve(selected.value, resolveResult.value, resolveNote.value.trim())
    resolveOpen.value = false
    openEntry(result.entry)
    await refresh()
    notify('success', result.entry.state === 'committed'
      ? `记录 #${result.entry.id} 已人工确认入账`
      : `记录 #${result.entry.id} 已人工确认未入账（请勿在随手记中重记）`)
  } catch (error) {
    notify('error', error instanceof Error ? error.message : '人工处理失败')
  } finally { resolveBusy.value = false }
}

async function confirmInterruptProcessing() {
  if (!selected.value || selectedState.value !== 'processing' || busy.value) return
  interruptConfirmOpen.value = false
  busy.value = true
  clearMessage()
  try {
    const result = await api.interrupt(selected.value)
    openEntry(result.entry)
    await refresh()
    notify('success', `记录 #${result.entry.id} ${result.entry.errorMessage ?? '已中断处理'}。`)
  } catch (error) { notify('error', error instanceof Error ? error.message : '中断处理失败') } finally { busy.value = false }
}

async function previewSubmit() {
  if (!selected.value || !debugEnabled.value) return
  const generation = suiLoginGeneration
  submitPreviewBusy.value = true
  clearMessage()
  try {
    const preview = await api.submitPreview(selected.value)
    if (generation !== suiLoginGeneration) return
    submitPreviewData.value = preview
    submitPreviewHeaders.value = JSON.stringify(preview.headers, null, 2)
    submitPreviewResult.value = null
    notify('info', '提交预览已生成；当前为 debug 模式，尚未提交。')
  } catch (error) { notify('error', error instanceof Error ? error.message : '生成提交预览失败') } finally { submitPreviewBusy.value = false }
}

function closeSubmitPreview() {
  submitPreviewData.value = null
  submitPreviewResult.value = null
  submitPreviewHeaders.value = ''
}

async function executeSubmitPreview() {
  if (!selected.value || !submitPreviewData.value || !debugEnabled.value) return
  let headers: Record<string, string>
  try {
    const parsed: unknown = JSON.parse(submitPreviewHeaders.value || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('headers 必须是 JSON 对象')
    headers = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value)]))
  } catch (error) {
    notify('error', error instanceof Error ? error.message : 'headers 格式不正确')
    return
  }
  submitPreviewBusy.value = true
  clearMessage()
  try {
    submitPreviewResult.value = await api.executeSubmitPreview(selected.value, { ...submitPreviewData.value, headers })
    const succeeded = submitPreviewResult.value.statusCode >= 200 && submitPreviewResult.value.statusCode < 300
    notify(succeeded ? 'success' : 'error', succeeded ? '随手记已返回成功响应。' : '随手记返回失败响应，详情见提交预览。')
  } catch (error) {
    noteSuiSessionError(error)
    if (error instanceof ApiError && error.code === 'stale_preview') closeSubmitPreview()
    notify('error', error instanceof Error ? error.message : '提交请求失败')
  } finally { submitPreviewBusy.value = false }
}

function resetCategoryForType() {
  if (draft.value) draft.value.categoryName = ''
}

function deleteEntry() {
  if (!selected.value || busy.value) return
  deleteConfirmOpen.value = true
}

function closeDeleteConfirm() {
  if (!busy.value) deleteConfirmOpen.value = false
}

async function confirmDeleteEntry() {
  if (!selected.value || busy.value) return
  deleteConfirmOpen.value = false
  busy.value = true
  try {
    await api.delete(selected.value)
    selected.value = null
    draft.value = null
    editingEntry.value = null
    text.value = ''
    await refresh()
    notify('success', '记录已删除')
  } catch (error) { notify('error', error instanceof Error ? error.message : '删除失败') } finally { busy.value = false }
}

// Escape closes the model suggestions before it can close the settings dialog.
function dismissModelSearch(event: KeyboardEvent) {
  if (!modelPickerActive.value || !(event.target instanceof HTMLInputElement)) return
  event.preventDefault()
  event.target.blur()
}

// Escape closes the topmost dialog through the same guarded handlers as its buttons.
// The record editor is excluded because closing it discards unsaved draft changes.
function handleKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || suiLoginOpen.value) return
  if (deleteConfirmOpen.value) closeDeleteConfirm()
  else if (resolveOpen.value) closeResolve()
  else if (interruptConfirmOpen.value) closeInterruptConfirm()
  else if (debugEnabled.value && submitPreviewData.value) closeSubmitPreview()
  else if (settingsOpen.value) settingsOpen.value = false
  else return
  event.preventDefault()
}

onMounted(async () => {
  void checkSuiSession()
  void loadUpdateStatus()
  updateStatusTimer = window.setInterval(() => { void loadUpdateStatus() }, 60_000)
  document.addEventListener('visibilitychange', loadUpdateStatus)
  document.addEventListener('keydown', handleKeydown)
  try {
    await Promise.all([refresh(), loadSettings(), loadBooks(), loadModels(), loadDebugStatus(), loadVersion()])
    await loadMetadata()
  } catch (error) {
    notify('error', error instanceof Error ? error.message : '加载失败')
  } finally {
    startRefreshTimer()
  }
})

onUnmounted(() => {
  updateMonitorStopped = true
  stopRefreshTimer()
  window.clearTimeout(floatingFeedbackTimer)
  window.clearTimeout(messageTimer)
  window.clearInterval(updateStatusTimer)
  window.clearTimeout(updateInstallTimer)
  document.removeEventListener('visibilitychange', loadUpdateStatus)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div v-if="availableUpdate" class="update-topline" role="status" aria-live="polite">
    <div class="update-topline-content">
      <span>发现新版本 {{ availableUpdate.version }}，<a :href="availableUpdate.url" target="_blank" rel="noopener noreferrer">查看更新详情</a></span>
      <button type="button" class="update-now compact-action" :disabled="updateInstalling || !latestUpdateStatus?.canAutoUpdate" :aria-busy="updateInstalling" @click="installUpdate">{{ updateInstalling ? '正在更新，请稍候…' : '立即更新' }}</button>
      <span v-if="!latestUpdateStatus?.canAutoUpdate" class="update-manual">当前运行方式不支持网页更新，请运行 <code>sui-copilot update</code> 并重启程序。</span>
      <span v-if="updateInstallMessage || latestUpdateStatus?.updateError" class="update-error" role="alert">{{ updateInstallMessage || latestUpdateStatus?.updateError }}</span>
    </div>
  </div>
  <div class="shell">
    <Teleport to="body">
      <div class="floating-feedback" role="status"><Transition name="time-fade"><span v-if="floatingFeedback">{{ floatingFeedback }}</span></Transition></div>
      <div class="app-message-region" aria-live="polite">
        <Transition name="toast">
          <div v-if="message" class="app-message" :class="`app-message-${messageKind}`">
            <p>{{ message }}</p>
            <button type="button" class="ghost compact-action" aria-label="关闭提示" @click="clearMessage">关闭</button>
          </div>
        </Transition>
      </div>
    </Teleport>

    <header class="app-header">
      <div class="brand">
        <div class="brand-meta">
          <p class="eyebrow">SUI COPILOT</p>
          <button type="button" class="app-version" :disabled="updateChecking || updateInstalling" :aria-busy="updateChecking" :aria-label="`当前版本 ${appVersion}，检查更新`" title="检查更新" @click="checkUpdate">
            <span class="version-label">{{ appVersion }}</span>
            <span v-if="updateChecking" class="spinner version-spinner" aria-hidden="true"></span>
          </button>
        </div>
        <h1>随手记记账助手</h1>
      </div>
      <div class="header-actions">
        <button type="button" class="secondary config-trigger" @click="openSettings">配置</button>
      </div>
    </header>

    <div v-if="suiLoginRequired || suiSessionState === 'unavailable'" class="sui-session-banner" :class="suiLoginRequired ? 'banner-warning' : 'banner-muted'">
      <p role="status">{{ suiSessionLabel }}</p>
      <button v-if="suiLoginRequired" type="button" class="compact-action" :disabled="suiSessionChecking" @click="suiLoginOpen = true">{{ suiSessionState === 'sui_session_not_configured' ? '登录随手记' : '重新登录' }}</button>
      <button v-else type="button" class="secondary compact-action" :disabled="suiSessionChecking" @click="checkSuiSession">检查连接</button>
    </div>
    <SuiLoginDialog v-if="suiLoginOpen" @close="suiLoginOpen = false" @authenticated="onSuiLogin" />

    <Teleport to="body">
      <div v-if="settingsOpen" class="modal-overlay config-overlay">
        <section v-focus tabindex="-1" class="card modal config-dialog" role="dialog" aria-modal="true" aria-labelledby="config-title">
          <div class="modal-header">
            <h2 id="config-title">配置</h2>
            <button type="button" class="ghost compact-action" aria-label="关闭配置" @click="settingsOpen = false">关闭</button>
          </div>
          <nav class="config-tabs" aria-label="配置页面">
            <button type="button" aria-controls="general-settings" :aria-pressed="settingsTab === 'general'" @click="settingsTab = 'general'">常规配置</button>
            <button type="button" aria-controls="integration-settings" :aria-pressed="settingsTab === 'integrations'" @click="settingsTab = 'integrations'">接口接入</button>
          </nav>
          <div class="modal-body">
            <div v-show="settingsTab === 'general'" id="general-settings" class="general-settings">
              <section class="config-group" aria-labelledby="ledger-settings-title">
                <h3 id="ledger-settings-title" class="config-group-title">随手记账号与账簿</h3>
                <div class="config-account-row">
                  <div class="config-account-status">
                    <span class="field-label">随手记账号</span>
                    <span class="session-status" :class="`session-status-${suiSessionTone}`" role="status"><span class="status-dot" aria-hidden="true"></span>{{ suiSessionState === 'authenticated' && !suiSessionChecking ? '已登录' : suiSessionLabel }}</span>
                  </div>
                  <div class="sui-session-actions">
                    <button type="button" class="secondary compact-action" :disabled="suiSessionChecking" @click="checkSuiSession">检查连接</button>
                    <button type="button" class="secondary compact-action" :disabled="suiSessionChecking" @click="suiLoginOpen = true">{{ suiSessionState === 'sui_session_not_configured' || suiSessionState === 'unavailable' ? '登录随手记' : '重新登录' }}</button>
                  </div>
                </div>
                <div class="form-field">
                  <label for="target-book" class="field-label">目标账簿</label>
                  <div class="config-book-controls">
                    <select id="target-book" v-model="settingsForm.sui_book_name" :disabled="!books.length" @change="selectBook">
                      <option value="" disabled>{{ books.length ? '请选择账簿' : '请先同步账簿' }}</option>
                      <option v-for="(book, index) in books" :key="`${book.name}-${index}`" :value="book.name">{{ book.name }}{{ book.current ? '（当前）' : '' }}</option>
                    </select>
                    <button type="button" class="secondary config-control" :disabled="settingsBusy || suiLoginRequired" @click="syncBooks">同步账簿列表</button>
                    <button type="button" class="secondary config-control" :disabled="settingsBusy || suiLoginRequired || !books.some(book => book.name === settingsForm.sui_book_name)" @click="syncSelectedBook">同步当前账簿分类</button>
                  </div>
                  <p v-if="suiSessionState === 'authenticated' && books.length && !ledgerReady" class="field-hint field-hint-warning" role="status">请确认目标账簿，再同步当前账簿分类。</p>
                </div>
                <LedgerMetadata v-if="syncedMetadata" class="synced-data" title="已同步账簿资料" :level="4" :metadata="syncedMetadata" :book-count="books.length" :books-updated-at="booksUpdatedAt" />
              </section>

              <section class="config-group" aria-labelledby="model-settings-title">
                <h3 id="model-settings-title" class="config-group-title">AI 解析</h3>
                <div class="form-grid">
                  <label class="form-field">
                    <span class="field-label">AI 服务商</span>
                    <select v-model="settingsForm.llm_provider" @change="changeProvider">
                      <option value="openai">OpenAI</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="custom">自定义（OpenAI-compatible）</option>
                    </select>
                  </label>
                  <label v-if="customProvider" class="form-field">
                    <span class="field-label">模型服务地址</span>
                    <input v-model="settingsForm.llm_base_url" type="url" placeholder="例如：https://example.com/v1">
                    <span class="field-hint">解析时追加 /chat/completions，同步模型时追加 /models。</span>
                  </label>
                  <div v-else class="form-field">
                    <span class="field-label">模型服务地址</span>
                    <code class="config-readonly">{{ providerBaseURL }}</code>
                  </div>
                  <label class="form-field">
                    <span class="field-label">模型服务 API Key</span>
                    <input v-model="secretForm.llm_api_key" type="password" autocomplete="new-password" placeholder="留空保持原值">
                    <span class="field-hint">{{ providerLabel }} 当前状态：{{ secretStatus.llm_api_key ? '已配置' : '未配置' }}</span>
                  </label>
                  <div class="form-field model-picker">
                    <div class="field-label-row">
                      <label class="field-label" for="llm-model">模型</label>
                      <button type="button" class="link" :disabled="settingsBusy" @click="refreshModels">同步模型列表</button>
                    </div>
                    <div class="model-input-wrap">
                      <input id="llm-model" v-model="modelInput" type="search" autocomplete="off" placeholder="输入模型 ID，或同步后搜索" @focus="beginModelSearch" @blur="closeModelSearch" @keydown.esc="dismissModelSearch">
                      <div v-if="modelPickerActive && modelMatches.length" class="model-hints">
                        <button v-for="model in modelMatches" :key="model.id" type="button" class="model-hint" @mousedown.prevent @click="chooseModel(model)"><span>{{ model.name || model.id }}</span><small>{{ model.id }}</small></button>
                      </div>
                    </div>
                    <span v-if="models.length" class="field-hint">已保存模型列表，共 {{ models.length }} 个模型{{ modelCatalogUpdatedAt ? ` · 同步于 ${formatBrowserDateTime(modelCatalogUpdatedAt)}` : '' }}</span>
                    <p v-if="modelPickerActive && modelQuery && models.length && !modelMatches.length" class="field-hint">没有匹配的模型。</p>
                  </div>
                  <div class="form-field full-width">
                    <div class="field-label-row">
                      <label for="llm-prompt" class="field-label">AI 解析补充 prompt</label>
                      <button type="button" class="link" :disabled="basePromptBusy" @click="toggleBasePrompt">{{ basePromptOpen ? '收起基础 prompt' : '预览基础 prompt' }}</button>
                    </div>
                    <textarea id="llm-prompt" v-model="settingsForm.llm_prompt" rows="3" placeholder="例如：备注保留原始地点和同行人。"></textarea>
                    <div v-if="basePromptOpen" class="code-panel"><div class="code-panel-title">基础 prompt · 只读</div><pre>{{ basePrompt }}</pre></div>
                    <p v-if="basePromptMessage" class="field-hint field-hint-error">{{ basePromptMessage }}</p>
                  </div>
                </div>
              </section>

              <section class="config-group" aria-labelledby="records-settings-title">
                <h3 id="records-settings-title" class="config-group-title">本地记录</h3>
                <div class="form-grid">
                  <label class="form-field">
                    <span class="field-label">已入账记录保留时限</span>
                    <select v-model="settingsForm.cleanup_retention_days" :disabled="settingsBusy || cleanupBusy">
                      <option v-for="option in cleanupRetentionOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                    <span class="field-hint">每天自动清理超过保留时限的已入账记录。</span>
                  </label>
                  <div class="form-field">
                    <span class="field-label">本地记录清理</span>
                    <div><button type="button" class="secondary config-control" :disabled="settingsBusy || cleanupBusy" @click="cleanupEntries">{{ cleanupBusy ? '清理中…' : '立即清理已过期记录' }}</button></div>
                    <p class="field-hint">按已保存的保留时限清理，并回收 SQLite 空间。</p>
                  </div>
                </div>
              </section>
            </div>
            <IntegrationSettings v-show="settingsTab === 'integrations'" id="integration-settings" />
          </div>
          <div v-show="settingsTab === 'general'" class="modal-footer">
            <p v-if="settingsMessage" class="notice" :class="`notice-${settingsMessageKind}`" role="status">{{ settingsMessage }}</p>
            <button type="button" :disabled="settingsBusy" @click="saveSettings">保存配置</button>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="debugEnabled && submitPreviewData" class="modal-overlay submit-preview-overlay" @click.self="closeSubmitPreview">
        <section class="card modal submit-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="submit-preview-title">
          <div class="modal-header">
            <div>
              <h2 id="submit-preview-title">提交预览 · Debug</h2>
              <p class="hint">仅预览不会自动提交；可修改请求参数后点击“直接提交”。</p>
            </div>
          </div>
          <div class="modal-body submit-preview-body">
            <label>Method<input v-model="submitPreviewData.method" :disabled="submitPreviewBusy"></label>
            <label>URL<input v-model="submitPreviewData.url" :disabled="submitPreviewBusy"></label>
            <label>Headers<textarea v-model="submitPreviewHeaders" class="mono" rows="5" :disabled="submitPreviewBusy"></textarea><span class="field-hint">JSON 对象；Cookie/Authorization 由后台保护，不接受前台覆盖。</span></label>
            <label>Payload<textarea v-model="submitPreviewData.payload" class="mono" rows="8" :disabled="submitPreviewBusy"></textarea></label>
            <div v-if="suiLoginRequired" class="sui-session-actions"><button type="button" class="secondary" :disabled="suiSessionChecking" @click="suiLoginOpen = true">登录随手记</button></div>
            <div v-if="submitPreviewResult" class="code-panel"><div class="code-panel-title">随手记返回</div><pre>{{ submitPreviewResultText }}</pre></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="secondary" :disabled="submitPreviewBusy" @click="closeSubmitPreview">关闭</button>
            <button type="button" :disabled="submitPreviewBusy" @click="executeSubmitPreview">{{ submitPreviewBusy ? '提交中…' : '直接提交' }}</button>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="interruptConfirmOpen" class="modal-overlay confirm-overlay" @click.self="closeInterruptConfirm">
        <section class="card confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="interrupt-confirm-title">
          <h2 id="interrupt-confirm-title">{{ interruptLabel }}</h2>
          <p class="confirm-message">中断记录 #{{ selected?.id }} 后，{{ selected?.bookId ? '可以检查草稿后手动提交。' : '可以重新解析。' }}后续记录会继续按顺序处理。</p>
          <div class="confirm-actions">
            <button v-focus type="button" class="secondary" :disabled="busy" @click="closeInterruptConfirm">取消</button>
            <button type="button" class="danger-action" :disabled="busy" @click="confirmInterruptProcessing">{{ busy ? '中断中…' : interruptLabel }}</button>
          </div>
        </section>
      </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="resolveOpen" class="modal-overlay confirm-overlay" @click.self="closeResolve">
        <section class="card confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="resolve-title">
          <h2 id="resolve-title">人工处理待核对记录</h2>
          <p class="hint">先在随手记流水里核对这一笔是否已入账。</p>
          <p class="confirm-message">确定记录 #{{ selected?.id }} 的实际结果是「{{ resolveResult === 'committed' ? '已入账' : '未入账' }}」吗？</p>
          <label class="form-field">备注<input v-model="resolveNote" type="text" placeholder="可选；记录核对依据，例如“随手记流水已确认存在”" :disabled="resolveBusy"></label>
          <div class="confirm-actions">
            <button v-focus type="button" class="secondary" :disabled="resolveBusy" @click="closeResolve">取消</button>
            <button type="button" :disabled="resolveBusy" @click="confirmResolve">{{ resolveBusy ? '处理中…' : '确认结果' }}</button>
          </div>
        </section>
      </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="deleteConfirmOpen" class="modal-overlay confirm-overlay" @click.self="closeDeleteConfirm">
        <section class="card confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-confirm-title">
          <h2 id="delete-confirm-title">删除记录</h2>
          <p class="confirm-message">确定删除记录 #{{ selected?.id }}？删除后不可恢复。</p>
          <div class="confirm-actions">
            <button v-focus type="button" class="secondary" :disabled="busy" @click="closeDeleteConfirm">取消</button>
            <button type="button" class="danger-action" :disabled="busy" @click="confirmDeleteEntry">删除记录</button>
          </div>
        </section>
      </div>
    </Teleport>

    <section class="card composer" :class="{ 'composer-editing': editing }">
      <div class="composer-head">
        <label for="input" class="composer-title">{{ editing ? '修改一笔' : '记一笔' }}</label>
        <span class="composer-shortcut" aria-hidden="true"><kbd>{{ submitShortcut }}</kbd><kbd>Enter</kbd>提交</span>
      </div>
      <textarea id="input" ref="composerInput" v-model="text" aria-describedby="composer-hint" placeholder="例如：今天中午在餐馆吃饭 35 元" @keydown.ctrl.enter.prevent="submit" @keydown.meta.enter.prevent="submit"></textarea>
      <div class="composer-footer">
        <p id="composer-hint" class="hint" :class="{ 'hint-warning': !editing && !ledgerReady }">{{ composerHint }}<button v-if="!editing && !ledgerReady" type="button" class="link" @click="openSettings">去配置</button></p>
        <div class="composer-actions">
          <button v-if="editing" type="button" class="secondary" :disabled="busy" @click="exitEdit">退出修改</button>
          <button type="button" :disabled="busy || !text.trim()" @click="submit">{{ busy ? '提交中…' : '提交' }}</button>
        </div>
      </div>
    </section>

    <div class="layout">
      <section class="card records" aria-labelledby="records-title">
        <div class="records-head">
          <div class="records-title">
            <h2 id="records-title">记录</h2>
            <button type="button" class="ghost compact-action" :disabled="refreshBusy" title="刷新并核对" @click="refreshAndReconcile">{{ refreshBusy ? '刷新中…' : '刷新' }}</button>
          </div>
          <div class="segmented" role="group" aria-label="记录筛选">
            <button type="button" :aria-pressed="!manualOnly" @click="manualOnly = false">全部</button>
            <button type="button" :aria-pressed="manualOnly" @click="manualOnly = true">待处理<span v-if="pendingCount" class="count-badge">{{ pendingCount }}</span></button>
          </div>
        </div>
        <div v-if="!entryRows.length" class="empty-state">
          <p class="empty-title">{{ manualOnly ? '没有需要手动确认的记录。' : '还没有记录。' }}</p>
          <p class="field-hint">{{ manualOnly ? '需要确认或提交失败的记录会显示在这里。' : '在上方写一句话，例如“今天午饭 35 元”。' }}</p>
        </div>
        <ul v-else class="entry-list">
          <li v-for="row in entryRows" :key="row.entry.id">
            <button type="button" class="entry-row" :class="{ active: selected?.id === row.entry.id }" :aria-current="selected?.id === row.entry.id ? 'true' : undefined" :disabled="busy" @click="submitFeedbackState = 'idle'; openEntry(row.entry)" @contextmenu.prevent="!busy && editEntry(row.entry)">
              <span class="entry-main">
                <span class="entry-text">{{ row.entry.inputText }}</span>
                <span class="entry-meta">#{{ row.entry.id }}<template v-if="row.time"> · {{ row.time }}</template><template v-if="row.category"> · {{ row.category }}</template></span>
              </span>
              <span class="entry-side">
                <span v-if="row.amount" class="entry-amount" :class="{ 'entry-amount-income': row.income }">{{ row.income ? '+' : '-' }}{{ row.amount }}</span>
                <span class="state" :class="stateClass(row.entry.state)">{{ entryStateLabel(row.entry) }}</span>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <section ref="detailElement" class="card detail" :class="{ 'detail-open': selected, 'detail-closing': detailClosing, 'detail-feedback-active': submitFeedbackState !== 'idle' }" aria-label="记录详情">
        <template v-if="selected">
          <div class="detail-header">
            <div class="detail-title">
              <h2>记录 #{{ selected.id }}</h2>
              <span class="state" :class="stateClass(selectedState)">{{ selectedStateLabel }}</span>
            </div>
            <button type="button" class="ghost compact-action" :disabled="busy" aria-label="关闭记录编辑器" @click="closeEntryDetail">关闭</button>
          </div>
          <div class="detail-source">
            <p class="detail-source-text">{{ selected.inputText }}</p>
            <div class="detail-source-meta">
              <span>{{ selectedMeta }}</span>
              <button v-if="canEditOriginal" type="button" class="link" :disabled="busy" @click="editSelectedText">修改原文</button>
            </div>
          </div>

          <template v-if="selectedState === 'queued' || selectedState === 'processing'">
            <div class="processing-panel">
              <p v-if="selected.bookId" class="processing-title">{{ selectedState === 'queued' ? '结构化账目已保存，等待校验。' : '正在校验记账字段与当前账簿资料。' }}</p>
              <p v-else class="processing-title">{{ selectedState === 'queued' ? '记录已保存，等待后台解析。' : '后台正在解析这条记录，请稍候。' }}</p>
              <p class="field-hint">字段明确的记录会自动提交，需要人工确认的记录会在此显示。</p>
            </div>
            <div v-if="selectedState === 'processing'" class="detail-actions detail-actions-center">
              <button type="button" class="danger-ghost" :disabled="busy" @click="interruptProcessing">{{ busy ? '中断中…' : interruptLabel }}</button>
            </div>
          </template>

          <template v-else-if="draft">
            <div v-if="selectedState === 'uncertain'" class="callout callout-warning" role="alert">
              <strong>写入结果未知，可能已入账</strong>
              <p v-if="selected.errorMessage">{{ selected.errorMessage }}</p>
              <p>请先核对随手记流水，再人工处理。</p>
              <small v-if="selected.errorCode">错误代码：{{ selected.errorCode }}</small>
              <div class="callout-actions">
                <button type="button" class="secondary compact-action" :disabled="busy || resolveBusy" @click="openResolve('committed')">确认已入账</button>
                <button type="button" class="secondary compact-action" :disabled="busy || resolveBusy" @click="openResolve('rejected')">确认未入账</button>
              </div>
            </div>
            <div v-else-if="selected.errorMessage && selectedState === 'rejected'" class="callout callout-danger" role="alert">
              <strong>失败详情</strong>
              <p>{{ selected.errorMessage }}</p>
              <small v-if="selected.errorCode">错误代码：{{ selected.errorCode }}</small>
            </div>
            <div v-else-if="selected.errorMessage && selectedState === 'needs_confirmation'" class="callout callout-warning">
              <strong>请核对后提交</strong>
              <p>{{ selected.errorMessage }}</p>
            </div>

            <fieldset class="draft-form" :disabled="selectedState === 'committed'" :inert="submitFeedbackState !== 'idle'">
              <legend class="visually-hidden">记账字段</legend>
              <div class="field" role="radiogroup" aria-labelledby="draft-type-label">
                <span id="draft-type-label" class="field-label">类型</span>
                <div class="segmented type-toggle">
                  <label><input v-model="draft.type" type="radio" name="draft-type" value="expense" @change="resetCategoryForType"><span>支出</span></label>
                  <label><input v-model="draft.type" type="radio" name="draft-type" value="income" @change="resetCategoryForType"><span>收入</span></label>
                </div>
              </div>
              <label class="field">
                <span class="field-label">金额<span class="required" aria-hidden="true">*</span></span>
                <span class="input-affix"><span aria-hidden="true">¥</span><input v-model="draft.amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"></span>
              </label>
              <label class="field">
                <span class="field-label">分类<span class="required" aria-hidden="true">*</span></span>
                <select v-model="draft.categoryName" :disabled="!categoryOptions.length">
                  <option value="" disabled>{{ categoryOptions.length ? '请选择二级分类' : '请先同步当前账簿分类' }}</option>
                  <option v-for="item in categoryOptions" :key="`draft-category-${item.id}`" :value="categoryLabel(item)">{{ categoryLabel(item) }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">账户<span class="required" aria-hidden="true">*</span></span>
                <select v-model="draft.accountName" :disabled="!syncedMetadata?.accounts.length">
                  <option value="" disabled>{{ syncedMetadata?.accounts.length ? '请选择账户' : '请先同步当前账簿资料' }}</option>
                  <option v-for="item in syncedMetadata?.accounts ?? []" :key="`draft-account-${item.id}`" :value="item.name">{{ item.name }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">日期<span class="required" aria-hidden="true">*</span></span>
                <input v-model="draft.date" autocomplete="off" placeholder="YYYY-MM-DD HH:mm">
              </label>
              <label class="field">
                <span class="field-label">商家</span>
                <select v-model="draft.storeName" :disabled="!syncedMetadata?.stores.length">
                  <option value="">无</option>
                  <option v-for="item in syncedMetadata?.stores ?? []" :key="`draft-store-${item.id}`" :value="item.name">{{ item.name }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">项目</span>
                <select v-model="draft.projectName" :disabled="!syncedMetadata?.projects.length">
                  <option value="">无</option>
                  <option v-for="item in syncedMetadata?.projects ?? []" :key="`draft-project-${item.id}`" :value="item.name">{{ item.name }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">成员</span>
                <select v-model="draft.memberName" :disabled="!syncedMetadata?.members.length">
                  <option value="">无</option>
                  <option v-for="item in syncedMetadata?.members ?? []" :key="`draft-member-${item.id}`" :value="item.name">{{ item.name }}</option>
                </select>
              </label>
              <label class="field field-full">
                <span class="field-label">备注</span>
                <textarea v-model="draft.memo" rows="2"></textarea>
              </label>
            </fieldset>

            <div class="detail-actions" :inert="submitFeedbackState !== 'idle'">
              <button type="button" class="danger-ghost" :disabled="busy" @click="deleteEntry">删除</button>
              <div v-if="selectedState !== 'committed'" class="detail-actions-main">
                <button v-if="debugEnabled" type="button" class="secondary" :disabled="busy || submitPreviewBusy || !requiredFieldsReady" @click="previewSubmit">{{ submitPreviewBusy ? '生成预览…' : '提交预览' }}</button>
                <button v-if="!selected.bookId" type="button" class="secondary" :disabled="busy || !canEditEntryState(selectedState)" @click="reparse">重新解析</button>
                <button type="button" class="secondary" :disabled="busy" @click="saveDraft">保存草稿</button>
                <button type="button" :disabled="busy" @click="saveAndConfirm">保存并提交</button>
              </div>
            </div>
          </template>

          <div v-if="suiLoginRequired && isSuiSessionIssue(selected.errorCode)" class="detail-login">
            <span class="field-hint">随手记登录已失效，登录后才能继续提交。</span>
            <button type="button" class="secondary compact-action" :disabled="suiSessionChecking" @click="suiLoginOpen = true">登录随手记</button>
          </div>
        </template>
        <div v-else class="detail-empty">
          <p class="empty-title">选择一条记录查看草稿。</p>
          <p class="field-hint">核对 AI 解析出的金额、分类和账户，确认无误后提交到随手记。</p>
        </div>
        <Transition name="submit-feedback-fade">
          <div v-if="submitFeedbackState !== 'idle'" class="submit-feedback-overlay" role="status" aria-live="polite" aria-atomic="true">
            <section class="submit-feedback-card" :class="`submit-feedback-state-${submitFeedbackState}`">
              <span v-if="submitFeedbackState === 'processing'" class="spinner submit-feedback-spinner" aria-hidden="true"></span>
              <strong>{{ submitFeedbackState === 'processing' ? '正在提交，请稍候' : submitFeedbackState === 'success' ? '提交成功' : selectedState === 'uncertain' ? '提交结果待核对' : '提交失败' }}</strong>
              <span class="field-hint">{{ submitFeedbackState === 'processing' ? '正在处理随手记记账请求。' : submitFeedbackState === 'success' ? '已成功记账，编辑窗口即将关闭。' : submitFeedbackError }}</span>
              <button v-if="submitFeedbackState === 'error' && suiLoginRequired" type="button" :disabled="suiSessionChecking" @click="suiLoginOpen = true">登录随手记</button>
              <button v-if="submitFeedbackState === 'error'" type="button" class="secondary" @click="submitFeedbackState = 'idle'">返回编辑</button>
            </section>
          </div>
        </Transition>
      </section>
    </div>

    <section v-if="syncedMetadata" class="card metadata-card">
      <LedgerMetadata title="账本资料" :level="2" :metadata="syncedMetadata" :book-count="books.length" :books-updated-at="booksUpdatedAt">
        <button type="button" class="secondary compact-action" @click="openSettings">重新同步</button>
      </LedgerMetadata>
    </section>
  </div>
</template>
