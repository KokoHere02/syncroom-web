<script setup lang="ts">
import { computed } from 'vue'
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import { usePreferences } from './preferences'

const preferences = usePreferences()
const volume = computed(() => preferences.settings.volume_percent)

function changeVolume(event: Event) {
  if (event.target instanceof HTMLInputElement) {
    preferences.change({ volume_percent: event.target.valueAsNumber })
  }
}
</script>

<template>
  <section class="workspace-preferences" aria-label="播放与提示">
    <article class="pref-card workspace-stagger-item" :style="{ '--stagger-index': 0 }">
      <header class="pref-card-head">
        <div>
          <h2>播放音量</h2>
          <p>进入房间后默认使用的媒体音量，可在播放器中随时微调。</p>
        </div>
        <output class="pref-value" :for="'workspace-volume'">{{ volume }}%</output>
      </header>
      <label class="volume-field">
        <span class="visually-hidden">播放音量</span>
        <input
          id="workspace-volume"
          class="volume-range"
          type="range"
          min="0"
          max="100"
          step="1"
          :value="volume"
          :style="{ '--range-value': volume + '%' }"
          @input="changeVolume"
        >
      </label>
      <div class="volume-scale" aria-hidden="true"><span>静音</span><span>50%</span><span>100%</span></div>
    </article>

    <section class="pref-card pref-switches workspace-stagger-item" :style="{ '--stagger-index': 1 }" aria-labelledby="workspace-switch-title">
      <header class="pref-section-head">
        <h2 id="workspace-switch-title">画面与提示</h2>
        <p>控制共学房间中的显示与消息提醒。</p>
      </header>
      <SwitchRoot
        class="pref-row"
        :model-value="preferences.settings.show_annotations"
        @update:model-value="preferences.change({ show_annotations: $event })"
      >
        <span class="pref-copy">
          <strong>显示画面批注</strong>
          <small>在播放器画面中显示成员留下的时间点批注。</small>
        </span>
        <span class="pref-switch" aria-hidden="true"><SwitchThumb class="pref-thumb" /></span>
      </SwitchRoot>
      <SwitchRoot
        class="pref-row"
        :model-value="preferences.settings.message_notifications"
        @update:model-value="preferences.change({ message_notifications: $event })"
      >
        <span class="pref-copy">
          <strong>房间新消息提示</strong>
          <small>有新讨论消息时显示轻量提醒，不打断播放。</small>
        </span>
        <span class="pref-switch" aria-hidden="true"><SwitchThumb class="pref-thumb" /></span>
      </SwitchRoot>
    </section>

    <p v-if="preferences.status" class="pref-status workspace-stagger-item" :style="{ '--stagger-index': 2 }" role="status">
      <span>{{ preferences.status }}</span>
      <AppButton
        v-if="!preferences.ready || preferences.status.startsWith('仅本次')"
        variant="plain"
        @click="preferences.retry"
      >
        重试
      </AppButton>
    </p>
  </section>
</template>

<style scoped>
.workspace-preferences {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.pref-card {
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 16px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
}
.pref-card-head,
.pref-section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.pref-card h2 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 680;
  line-height: 1.45;
}
.pref-card p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}
.pref-value {
  flex: none;
  min-width: 52px;
  padding: 4px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 74%, transparent);
  color: var(--link);
  font: 650 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  text-align: center;
}
.volume-field {
  display: block;
  margin-top: 20px;
}
.volume-range {
  --range-value: 100%;
  display: block;
  width: 100%;
  height: 24px;
  margin: 0;
  appearance: none;
  border: 0;
  outline: none;
  background: transparent;
  cursor: pointer;
}
.volume-range::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--link) 0,
    var(--link) var(--range-value),
    color-mix(in srgb, var(--selection) 85%, var(--divider)) var(--range-value),
    color-mix(in srgb, var(--selection) 85%, var(--divider)) 100%
  );
}
.volume-range::-moz-range-track {
  height: 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 85%, var(--divider));
}
.volume-range::-moz-range-progress {
  height: 6px;
  border-radius: 999px;
  background: var(--link);
}
.volume-range::-webkit-slider-thumb {
  width: 18px;
  height: 18px;
  margin-top: -6px;
  appearance: none;
  border: 2px solid var(--link);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 3px 8px -3px light-dark(rgb(15 23 42 / .32), rgb(0 0 0 / .7));
  transition: transform 160ms var(--ease);
}
.volume-range::-moz-range-thumb {
  width: 18px;
  height: 18px;
  border: 2px solid var(--link);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 3px 8px -3px light-dark(rgb(15 23 42 / .32), rgb(0 0 0 / .7));
  transition: transform 160ms var(--ease);
}
.volume-range:active::-webkit-slider-thumb,
.volume-range:active::-moz-range-thumb { transform: scale(1.08); }
.volume-range:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--link);
  outline-offset: 3px;
}
.volume-scale {
  display: flex;
  justify-content: space-between;
  margin-top: 2px;
  color: var(--text-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.pref-switches { padding-block: 18px 8px; }
.pref-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  width: calc(100% + 16px);
  min-height: 62px;
  margin: 10px -8px 0;
  padding: 10px 8px;
  border: 0;
  border-top: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  border-radius: 12px;
  background: transparent;
  color: var(--text);
  text-align: start;
  transition: background-color 180ms ease;
}
.pref-row:hover { background: color-mix(in srgb, var(--selection) 48%, transparent); }
.pref-row:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: -2px;
}
.pref-copy { display: grid; gap: 2px; min-width: 0; }
.pref-copy strong { font-size: 13px; font-weight: 620; line-height: 1.45; }
.pref-copy small { color: var(--text-muted); font-size: 11.5px; line-height: 1.55; }
.pref-switch {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  width: 42px;
  height: 24px;
  padding: 2px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text-muted) 26%, var(--surface));
  transition: background-color 220ms ease;
}
.pref-thumb {
  display: block;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 2px 5px rgb(15 23 42 / .22);
  transition: transform 260ms cubic-bezier(.34, 1.56, .64, 1);
}
.pref-row[data-state="checked"] .pref-switch { background: var(--link); }
.pref-row[data-state="checked"] .pref-thumb { transform: translateX(18px); }
.pref-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 42px;
  margin: 0;
  padding: 8px 12px 8px 16px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 68%, transparent);
  color: var(--text-muted);
  font-size: 12px;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 560px) {
  .pref-card { padding: 16px; }
  .pref-row { min-height: 68px; }
}
@media (pointer: coarse) {
  .pref-row { min-height: 72px; }
}
@media (prefers-reduced-motion: reduce) {
  .pref-row,
  .pref-switch,
  .pref-thumb,
  .volume-range::-webkit-slider-thumb { transition: none; }
}
</style>
