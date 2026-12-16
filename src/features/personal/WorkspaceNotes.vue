<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { useAccountStore } from '../auth/account'
import { draftContexts } from '../notes/drafts'
import NoteEditor from '../notes/NoteEditor.vue'
import NoteList from '../notes/NoteList.vue'

withDefaults(defineProps<{ showCreate?: boolean }>(), { showCreate: true })

const account = useAccountStore()
const revision = ref(0)
const context = ref('personal')
const composerOpen = ref(false)
const recovered = ref<{ context: string; label: string }[]>([])
const editor = useTemplateRef<InstanceType<typeof NoteEditor>>('editor')
const composerEl = useTemplateRef<HTMLElement>('composerEl')

async function flushNote(id: string) {
  return editor.value?.recordId === id ? editor.value.flushEdit() : true
}

async function openComposer() {
  composerOpen.value = true
  await nextTick()
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  composerEl.value?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
  editor.value?.focusEditor()
}

defineExpose({ openComposer })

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
      :show-create="showCreate"
      :actor="account.user.id"
      :flush-note="flushNote"
      :revision="revision"
      @create="openComposer"
    />

    <Transition name="composer">
      <section
        v-if="composerOpen"
        ref="composerEl"
        class="notes-composer"
        aria-labelledby="workspace-notes-editor-title"
      >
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
  margin-top: 16px;
  padding: 18px 20px 20px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 16px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
  scroll-margin-top: 80px;
}

.composer-heading {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 10px 14px;
}

.composer-heading > div {
  flex: 1 1 260px;
  min-width: 0;
}

.composer-heading h2 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 680;
  line-height: 1.45;
}

.composer-heading p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.privacy-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 2px 9px;
  border: 1px solid color-mix(in srgb, var(--ink) 30%, var(--ws-border, var(--divider)));
  border-radius: 999px;
  color: var(--ink);
  background: color-mix(in srgb, var(--published-bg) 74%, transparent);
  font-size: 10.5px;
  font-weight: 550;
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
  min-height: 30px;
  padding: 3px 11px;
  font-size: 11.5px;
}

.draft-recovery {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  margin-top: 14px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 12px;
  background: var(--ws-card-soft, transparent);
}

.draft-recovery-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.draft-recovery-heading strong {
  color: var(--text);
  font-size: 12px;
}

.draft-recovery-heading span {
  flex: none;
  color: var(--text-muted);
  font: 600 10.5px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.draft-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.draft-link {
  justify-content: flex-start;
  max-width: 100%;
  min-height: 30px;
  padding: 3px 10px;
  font-size: 11.5px;
  font-weight: 550;
  text-align: start;
  overflow-wrap: anywhere;
}

.composer-enter-active {
  transition: opacity 220ms var(--ease), transform 260ms cubic-bezier(.16, 1, .3, 1);
}

.composer-leave-active {
  transition: opacity 140ms ease, transform 140ms ease;
}

.composer-enter-from,
.composer-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

@media (max-width: 520px) {
  .notes-composer { padding: 15px; }
  .composer-heading { gap: 8px; }
  .privacy-mark { margin-left: auto; }
  .draft-actions { display: grid; }
  .draft-link { width: 100%; }
}

@media (prefers-reduced-motion: reduce) {
  .composer-enter-active,
  .composer-leave-active { transition: none; }
}
</style>
