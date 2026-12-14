<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { useAccountStore } from '../auth/account'
import { draftContexts } from '../notes/drafts'
import NoteEditor from '../notes/NoteEditor.vue'
import NoteList from '../notes/NoteList.vue'

const account = useAccountStore()
const revision = ref(0)
const context = ref('personal')
const composerOpen = ref(false)
const recovered = ref<{ context: string; label: string }[]>([])
const editor = ref<InstanceType<typeof NoteEditor>>()

async function flushNote(id: string) {
  return editor.value?.recordId === id ? editor.value.flushEdit() : true
}

async function openComposer() {
  composerOpen.value = true
  await nextTick()
  editor.value?.focusEditor()
}

watch(
  [() => account.user?.id, revision],
  async ([actor], _, cleanup) => {
    let current = true
    cleanup(() => {
      current = false
    })
    if (typeof actor !== 'string') return
    const entries = await draftContexts(actor).catch(() => [])
    if (current) recovered.value = entries.filter(draft => draft.context !== 'personal')
  },
  { immediate: true },
)
</script>

<template>
  <section class="workspace-notes" aria-label="私人笔记工作台">
    <NoteList
      v-if="account.user"
      :key="account.user.id"
      workspace
      :actor="account.user.id"
      :flush-note="flushNote"
      :revision="revision"
      @create="openComposer"
    />

    <Transition name="composer">
      <section v-if="composerOpen" class="notes-composer" aria-labelledby="workspace-notes-editor-title">
        <header class="composer-heading">
          <div>
            <h2 id="workspace-notes-editor-title">写私人笔记</h2>
            <p>私人笔记仅本人可见，保存后会归入上方笔记列表。</p>
          </div>
          <span class="privacy-mark">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="3" y="7" width="10" height="7" rx="2" />
              <path d="M5 7V5a3 3 0 0 1 6 0v2" />
            </svg>
            仅本人可见
          </span>
          <AppButton class="close-composer" variant="plain" @click="composerOpen = false">收起</AppButton>
        </header>

        <div v-if="recovered.length" class="draft-recovery">
          <div class="draft-recovery-heading">
            <strong>本机待保存的草稿</strong>
            <span>{{ recovered.length }} 条</span>
          </div>
          <div class="draft-actions">
            <AppButton
              v-for="draft in recovered"
              :key="draft.context"
              class="draft-link"
              variant="plain"
              @click="context = draft.context"
            >
              继续编辑 · {{ draft.label }}
            </AppButton>
          </div>
        </div>

        <NoteEditor
          v-if="account.user"
          ref="editor"
          :key="account.user.id + context"
          :actor="account.user.id"
          :context="context"
          @saved="revision++"
          @deleted="revision++"
        />
      </section>
    </Transition>
  </section>
</template>

<style scoped>
.workspace-notes {
  width: 100%;
  min-width: 0;
  color: var(--text);
}
.notes-composer {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--divider);
}
.composer-heading {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 9px 14px;
}
.composer-heading > div {
  flex: 1 1 260px;
  min-width: 0;
}
.composer-heading h2 {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}
.composer-heading p {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: 9px;
  line-height: 1.6;
}
.privacy-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 1px 7px;
  border: 1px solid color-mix(in srgb, var(--ink) 42%, var(--divider));
  border-radius: 999px;
  color: var(--ink);
  background: color-mix(in srgb, var(--published-bg) 58%, transparent);
  font-size: 9px;
  white-space: nowrap;
}
.privacy-mark svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.close-composer {
  min-height: 26px;
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 9px;
}
.draft-recovery {
  display: grid;
  gap: 7px;
  padding: 12px 0;
  margin-top: 12px;
  border-top: 1px solid var(--divider);
  border-bottom: 1px solid var(--divider);
}
.draft-recovery-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.draft-recovery-heading strong { font-size: 10px; }
.draft-recovery-heading span {
  flex: none;
  color: var(--text-muted);
  font: 600 9px/1.4 Consolas, monospace;
}
.draft-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.draft-link {
  justify-content: flex-start;
  max-width: 100%;
  min-height: 28px;
  padding: 3px 7px;
  border-radius: 5px;
  font-size: 9px;
  font-weight: 500;
  text-align: start;
  overflow-wrap: anywhere;
}
.composer-enter-active,
.composer-leave-active {
  transition: opacity 140ms ease;
}
.composer-enter-from,
.composer-leave-to { opacity: 0; }
@media (max-width: 520px) {
  .composer-heading { gap: 7px; }
  .privacy-mark { margin-left: auto; }
  .draft-actions { display: grid; }
  .draft-link { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .composer-enter-active,
  .composer-leave-active { transition: none; }
}
</style>
