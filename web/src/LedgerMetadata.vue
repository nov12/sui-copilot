<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CategoryOption, SyncedMetadata } from './api'
import { formatBrowserDateTime, isLeafCategory } from './display'

const props = defineProps<{
  metadata: SyncedMetadata
  title: string
  level: 2 | 4
  bookCount: number
  booksUpdatedAt: string
}>()

type CategoryGroup = { parent: CategoryOption; children: CategoryOption[] }

const expanded = ref(false)
const headingTag = computed(() => `h${props.level}`)
const subheadingTag = computed(() => `h${props.level + 1}`)
const categoryColumns = computed(() => [
  { key: 'expense', title: '支出分类', count: props.metadata.categories.expense.length, groups: buildCategoryGroups(props.metadata.categories.expense) },
  { key: 'income', title: '收入分类', count: props.metadata.categories.income.length, groups: buildCategoryGroups(props.metadata.categories.income) },
])
const otherLists = computed(() => [
  { key: 'store', title: '商家', items: props.metadata.stores },
  { key: 'account', title: '账户', items: props.metadata.accounts },
  { key: 'project', title: '项目', items: props.metadata.projects },
  { key: 'member', title: '成员', items: props.metadata.members },
])

function buildCategoryGroups(items: CategoryOption[]): CategoryGroup[] {
  const groups: CategoryGroup[] = []
  const groupsByID = new Map<string, CategoryGroup>()
  for (const item of items) {
    if (item.parentId) continue
    const group = { parent: item, children: [] }
    groups.push(group)
    groupsByID.set(item.id, group)
  }
  for (const item of items) {
    if (!item.parentId) continue
    let group = groupsByID.get(item.parentId)
    if (!group) {
      group = { parent: { id: item.parentId, name: item.parentName || '未命名一级分类', level: 1, isLeaf: false }, children: [] }
      groups.push(group)
      groupsByID.set(item.parentId, group)
    }
    group.children.push(item)
  }
  return groups
}
</script>

<template>
  <div class="ledger-metadata">
    <div class="metadata-heading">
      <div>
        <component :is="headingTag" class="metadata-title">{{ title }}</component>
        <div class="metadata-sync-info">
          <span class="field-hint">共 {{ bookCount }} 个账本 · 账本资料同步于 <Transition name="time-fade" mode="out-in"><span :key="metadata.fetchedAt" class="synced-time">{{ formatBrowserDateTime(metadata.fetchedAt) }}</span></Transition></span>
          <span class="field-hint">当前账簿：{{ metadata.currentBook.name }}<template v-if="booksUpdatedAt"> · 账本列表同步于 <Transition name="time-fade" mode="out-in"><span :key="booksUpdatedAt" class="synced-time">{{ formatBrowserDateTime(booksUpdatedAt) }}</span></Transition></template></span>
        </div>
      </div>
      <button type="button" class="ghost compact-action" :aria-label="expanded ? '收起账本资料' : '展开账本资料'" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起' : '展开' }}</button>
    </div>
    <div v-if="expanded" class="metadata-body">
      <p class="field-hint">一级分类仅用于分组，记账必须选择二级分类。</p>
      <div class="category-columns">
        <section v-for="column in categoryColumns" :key="column.key">
          <component :is="subheadingTag" class="metadata-subtitle">{{ column.title }}（{{ column.count }}）</component>
          <div class="category-tree">
            <div v-for="group in column.groups" :key="`${column.key}-group-${group.parent.id}`" class="category-group">
              <div class="category-parent">
                <span>{{ group.parent.name }}</span>
                <small>{{ isLeafCategory(group.parent) ? '二级分类' : '一级分类' }}</small>
              </div>
              <ul v-if="group.children.length" class="chip-list">
                <li v-for="item in group.children" :key="`${column.key}-${item.id}`" class="chip">{{ item.name }}</li>
              </ul>
            </div>
          </div>
        </section>
      </div>
      <div class="metadata-extra-columns">
        <section v-for="list in otherLists" :key="list.key">
          <component :is="subheadingTag" class="metadata-subtitle">{{ list.title }}（{{ list.items.length }}）</component>
          <ul v-if="list.items.length" class="chip-list">
            <li v-for="item in list.items" :key="`${list.key}-${item.id}`" class="chip">{{ item.name }}</li>
          </ul>
          <p v-else class="field-hint">暂无</p>
        </section>
      </div>
      <div v-if="$slots.default" class="metadata-actions"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.metadata-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; min-width: 0; }
.metadata-heading > div { min-width: 0; }
.metadata-heading > button { flex: none; }
.metadata-title { font-size: .9375rem; font-weight: 650; }
.metadata-sync-info { display: grid; gap: 2px; margin-top: 2px; }
.metadata-sync-info .field-hint { overflow-wrap: anywhere; }
.metadata-body { display: grid; gap: 18px; margin-top: 14px; }
.category-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.metadata-subtitle { margin: 0 0 10px; color: var(--text-secondary); font-size: .8125rem; font-weight: 650; }
.category-tree { display: grid; gap: 12px; }
.category-group { display: grid; gap: 6px; }
.category-parent { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; color: var(--text); font-size: .8125rem; font-weight: 600; }
.category-parent small { flex: none; color: var(--text-muted); font-size: .6875rem; font-weight: 500; }
.chip-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.chip { max-width: 100%; padding: 2px 10px; border: 1px solid var(--border); border-radius: 999px; color: var(--text-secondary); background: var(--surface-raised); font-size: .75rem; line-height: 1.6; overflow-wrap: anywhere; }
.metadata-extra-columns { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px; }
.metadata-extra-columns .chip-list { max-height: 180px; overflow-y: auto; }
.metadata-actions { display: flex; justify-content: flex-end; }
@media (max-width: 760px) {
  .category-columns { grid-template-columns: minmax(0, 1fr); }
  .metadata-extra-columns { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
}
</style>
