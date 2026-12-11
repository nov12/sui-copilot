<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { copyTextToClipboard } from './clipboard'

const props = defineProps<{
  examples: { label: string; text: string }[]
  copyLabel: string
  selectLabel?: string
}>()

const selected = ref(0)
const text = computed(() => props.examples[selected.value]?.text ?? '')
const feedback = ref('')

watch(text, () => { feedback.value = '' })

async function copy() {
  const value = text.value
  const copied = await copyTextToClipboard(value)
  if (value === text.value) feedback.value = copied ? '已复制' : '复制失败，可以手动选择内容复制。'
}
</script>

<template>
  <div class="code-example">
    <div class="example-controls">
      <select v-if="examples.length > 1" v-model="selected" :aria-label="selectLabel || '示例格式'">
        <option v-for="(example, index) in examples" :key="example.label" :value="index">{{ example.label }}</option>
      </select>
      <span v-else class="example-label">{{ examples[0]?.label }}</span>
      <button type="button" class="ghost compact-action" @click="copy">{{ copyLabel }}</button>
    </div>
    <pre tabindex="0"><code>{{ text }}</code></pre>
    <p v-if="feedback" class="field-hint copy-feedback" role="status">{{ feedback }}</p>
  </div>
</template>

<style scoped>
.code-example { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-sunken); }
.example-controls { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--border); background: rgb(255 255 255 / .02); }
.example-controls select { width: auto; min-height: 30px; padding: 4px 30px 4px 10px; background-position: right 8px center; font-size: .75rem; }
.example-label { color: var(--text-muted); font-size: .75rem; }
.code-example pre { margin: 0; padding: 12px; overflow: auto; color: var(--text-secondary); font: .78rem/1.6 var(--font-mono); }
.copy-feedback { padding: 0 12px 10px; }
</style>
