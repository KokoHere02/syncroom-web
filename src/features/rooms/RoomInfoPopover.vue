<script setup lang="ts">
import { computed, useId } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'

const props = defineProps<{
  id: string
  status: string
  memberCount: number
  capacity: number
}>()
const titleId = useId()
const statusLabel = computed(() => props.status === 'ended' ? '已归档' : '进行中')
</script>

<template>
  <AppPopover label="房间信息" side="top" align="end">
    <template #trigger>
      <AppButton variant="bare" class="room-info-trigger" aria-haspopup="dialog">
        <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="6.5"/><path d="M9 8v4.3M9 5.5v.1"/></svg>
        <span>房间信息</span>
      </AppButton>
    </template>
    <section class="room-info" :aria-labelledby="titleId">
      <header>
        <h3 :id="titleId">房间信息</h3>
        <span class="room-state" :data-ended="status === 'ended'">{{ statusLabel }}</span>
      </header>
      <dl>
        <div><dt>成员</dt><dd>{{ memberCount }} / {{ capacity }} 人</dd></div>
        <div><dt>房间 ID</dt><dd class="room-id">{{ id }}</dd></div>
      </dl>
    </section>
  </AppPopover>
</template>

<style scoped>
.room-info-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 3px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--text-muted);
  font-size: 12px;
}
.room-info-trigger svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.room-info {
  display: grid;
  gap: 12px;
  width: min(260px, calc(100vw - 48px));
}
.room-info header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.room-info h3 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -.01em;
}
.room-state {
  padding: 1px 7px;
  border-radius: 999px;
  color: var(--ink);
  background: var(--published-bg);
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
}
.room-state[data-ended="true"] {
  color: var(--text-muted);
  background: var(--selection);
}
.room-info dl {
  display: grid;
  gap: 9px;
  margin: 0;
}
.room-info dl > div {
  display: grid;
  gap: 3px;
  padding-top: 9px;
  border-top: 1px solid var(--divider);
}
.room-info dt {
  color: var(--text-muted);
  font-size: 11px;
}
.room-info dd {
  margin: 0;
  color: var(--text);
  font-size: 12.5px;
}
.room-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  user-select: all;
}
@media(hover:hover) {
  .room-info-trigger:hover:enabled {
    color: var(--text);
    background: var(--selection);
  }
}
@media(pointer:coarse) {
  .room-info-trigger { min-height: 44px; padding-inline: 10px; }
}
</style>
