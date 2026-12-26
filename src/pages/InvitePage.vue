<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { useToastStore } from '../components/ui/toast'
import { useAccountStore } from '../features/auth/account'
import { message, record } from '../features/media/api'
import { RoomError, request, roomWriter } from '../features/rooms/api'

type Phase = 'loading' | 'ready' | 'existing' | 'error'
type Recovery = 'retry' | 'login' | 'rooms' | 'library'

interface Failure {
  title: string
  detail: string
  hint: string
  recovery: Recovery
  secondary?: Recovery
}

const account = useAccountStore()
const toast = useToastStore()
const route = useRoute()
const router = useRouter()
const path = '/invites/' + encodeURIComponent(String(route.params.token))
const controller = new AbortController()
const post = roomWriter()

const phase = ref<Phase>('loading')
const checking = ref(false)
const joining = ref(false)
const existingRoomId = ref('')
const existingRoomName = ref('')
const failure = ref<Failure>()
const errorHeading = ref<HTMLElement>()

const loginLink = { name: 'login', query: { redirect: route.fullPath } } as const
const registerLink = { name: 'register', query: { redirect: route.fullPath } } as const
const roomLink = computed(() => '/rooms/' + existingRoomId.value)
const accountInitial = computed(() => Array.from(account.user?.nickname ?? '我')[0] ?? '我')

const headlineLead = computed(() => {
  if (phase.value === 'existing') return '回来继续一起'
  if (phase.value === 'loading') return '正在为你'
  if (phase.value === 'ready' && account.user) return '一起把这一段'
  return '先登录，再一起'
})

const headlineAccent = computed(() => {
  if (phase.value === 'existing') return '看'
  if (phase.value === 'loading') return '留座'
  return account.user ? '看懂' : '入座'
})

const lede = computed(() => {
  if (phase.value === 'existing') return '你是这间房间的成员。回到房间会继续当前进度，之前的讨论和笔记都还在。'
  if (phase.value === 'loading') return '正在核对邀请是否有效，很快就好。'
  if (phase.value === 'error') return failure.value?.detail ?? '暂时无法确认这张邀请。'
  if (!account.user) return '这张邀请仍然有效。登录后，你的账号会以成员身份进入房间，不必再向房主索取新链接。'
  return '房主给你留了一张观看席位。进入同一块屏幕，跟着房间进度一起看、一起暂停、各自记笔记。'
})

const statusLabel = computed(() => {
  if (phase.value === 'existing') return '已在房间'
  if (phase.value === 'error') return '无法进入'
  if (phase.value === 'loading') return '正在核对'
  return '邀请有效'
})

const statusTone = computed(() => {
  if (phase.value === 'existing') return 'member'
  if (phase.value === 'error') return 'error'
  if (phase.value === 'loading') return 'pending'
  return 'valid'
})

const roomKicker = computed(() => phase.value === 'existing' ? '你已在这间房间' : '邀请已确认')
const roomTitle = computed(() => phase.value === 'existing'
  ? existingRoomName.value || '你的观看房间'
  : '一场正在进行的共看')
const roomDetail = computed(() => phase.value === 'existing'
  ? '当前进度、讨论和笔记都会保留。'
  : '房间名称和正在观看的内容会在加入后显示。')

const primaryErrorLabel = computed(() => {
  if (failure.value?.recovery === 'retry') return checking.value ? '正在检查…' : '重新检查'
  if (failure.value?.recovery === 'rooms') return '回到我的房间'
  if (failure.value?.recovery === 'library') return '返回片库'
  return account.user ? '重新登录' : '登录后继续'
})

const errorPrimaryTo = computed(() => {
  if (failure.value?.recovery === 'login') return loginLink
  if (failure.value?.recovery === 'rooms') return '/me/rooms'
  return '/library'
})

const errorSecondaryTo = computed(() => failure.value?.secondary === 'library' ? '/library' : '')

const features = [
  { index: '01', title: '同一进度', copy: '播放、暂停和倍速跟随房间，不会各看各的。' },
  { index: '02', title: '边看边聊', copy: '讨论与画面批注留在对应时间点，回看也能接上。' },
  { index: '03', title: '笔记归你', copy: '一起看的过程共享，私人笔记和观看进度只属于你。' },
]

function failureFor(cause: unknown, action: 'preview' | 'join' = 'preview'): Failure {
  if (cause instanceof RoomError) {
    switch (cause.code) {
      case 'INVITE_INVALID':
        return {
          title: '这张邀请已经失效',
          detail: '链接可能已被房主更换或撤销，也可能邀请名额已经用完。',
          hint: '请向房主索取一条新的邀请链接，再重新打开。',
          recovery: 'library',
        }
      case 'INVITE_EXPIRED':
        return {
          title: '这张邀请已经过期',
          detail: '邀请链接有使用期限，当前期限已经结束。',
          hint: '请房主重新生成邀请，再打开新的链接。',
          recovery: 'library',
        }
      case 'ROOM_CLOSED':
        return {
          title: '这个房间已经结束',
          detail: '房间已经归档，不能再加入新成员。',
          hint: account.user ? '如果你曾是成员，仍可从「我的房间」回顾讨论与笔记。' : '登录后可从「我的房间」查看曾参与的归档。',
          recovery: account.user ? 'rooms' : 'login',
          secondary: 'library',
        }
      case 'JOIN_PAUSED':
        return {
          title: '房主暂时关闭了入场',
          detail: '邀请本身有效，但房主现在暂停了新成员加入。',
          hint: '稍后重新检查；也可以请房主在房间设置中恢复加入。',
          recovery: 'retry',
          secondary: 'library',
        }
      case 'ROOM_FULL':
        return {
          title: '这间房间已经坐满了',
          detail: '邀请仍然有效，但目前没有空余席位。',
          hint: '稍后重新检查；若有成员离开，就可以加入。',
          recovery: 'retry',
          secondary: 'library',
        }
      case 'MEMBER_BANNED':
        return {
          title: '暂时无法加入这个房间',
          detail: '房主已将你的账号设为不可再次进入。',
          hint: '如有疑问，请联系房主；你仍可以浏览片库中的其他内容。',
          recovery: 'library',
        }
      case 'FORBIDDEN':
      case 'MEDIA_FORBIDDEN':
        return {
          title: '暂时没有进入权限',
          detail: '当前账号无法进入这间房间，或房间片源未向你开放。',
          hint: '请联系房主确认成员身份与观看授权。',
          recovery: 'library',
        }
      case 'NOT_FOUND':
        return {
          title: '没有找到这个房间',
          detail: '邀请或房间可能已经被移除。',
          hint: '请确认链接完整，或向房主重新索取。',
          recovery: 'library',
        }
      case 'ROOM_UNAVAILABLE':
        return {
          title: '邀请服务暂时没有响应',
          detail: message(cause),
          hint: '网络恢复后可以重新检查，或稍后再打开链接。',
          recovery: 'retry',
          secondary: 'library',
        }
    }
    if (cause.status === 401) return loginFailure()
    if (cause.status === 403) {
      return {
        title: '暂时没有进入权限',
        detail: '当前账号无法完成这次加入操作。',
        hint: '请联系房主确认成员身份与观看授权。',
        recovery: 'library',
      }
    }
    if (cause.status === 404) {
      return {
        title: '没有找到这个房间',
        detail: '邀请或房间可能已经被移除。',
        hint: '请确认链接完整，或向房主重新索取。',
        recovery: 'library',
      }
    }
    if (cause.status === 410) {
      return {
        title: '这张邀请已经失效',
        detail: '邀请链接不再可用。',
        hint: '请向房主索取一条新的邀请链接。',
        recovery: 'library',
      }
    }
    if (cause.status === 409) {
      return {
        title: '房间状态刚刚发生了变化',
        detail: '在你操作时，房间的加入状态可能已经改变。',
        hint: '重新检查一次，会看到房主当前设置的加入状态。',
        recovery: 'retry',
        secondary: 'library',
      }
    }
    if (cause.status >= 500) {
      return {
        title: '邀请服务暂时没有响应',
        detail: message(cause),
        hint: '网络恢复后可以重新检查，或稍后再打开链接。',
        recovery: 'retry',
        secondary: 'library',
      }
    }
  }
  if (action === 'join') {
    return {
      title: '这次还没能加入',
      detail: message(cause),
      hint: '邀请页仍然保留。重新检查后可以再次尝试。',
      recovery: 'retry',
      secondary: 'library',
    }
  }
  return {
    title: '暂时无法确认这张邀请',
    detail: message(cause),
    hint: '网络恢复后可以重新检查，或稍后再打开链接。',
    recovery: 'retry',
    secondary: 'library',
  }
}

function loginFailure(): Failure {
  return {
    title: '登录状态已失效',
    detail: '为保护房间内容，需要重新登录后才能继续加入。',
    hint: '登录后会回到这张邀请，不必重新找链接。',
    recovery: 'login',
  }
}

function showFailure(cause: unknown, action: 'preview' | 'join' = 'preview') {
  const info = failureFor(cause, action)
  failure.value = info
  phase.value = 'error'
  toast.push({
    tone: 'error',
    title: info.title,
    message: info.detail,
    timeout: 8000,
  })
  void nextTick(() => errorHeading.value?.focus())
}

async function preview() {
  if (checking.value || joining.value) return
  checking.value = true
  failure.value = undefined
  phase.value = 'loading'
  try {
    const data = await request(path, controller.signal)
    if (!record(data) || (data.status !== 'available' && typeof data.room_id !== 'string')) {
      throw new Error('邀请信息格式有误')
    }
    if (typeof data.room_id === 'string' && data.room_id) {
      existingRoomId.value = data.room_id
      existingRoomName.value = typeof data.name === 'string' ? data.name : ''
      phase.value = 'existing'
    } else {
      existingRoomId.value = ''
      existingRoomName.value = ''
      phase.value = 'ready'
    }
  } catch (cause) {
    if (!controller.signal.aborted) showFailure(cause)
  } finally {
    if (!controller.signal.aborted) checking.value = false
  }
}

async function accept() {
  if (!account.user || joining.value || checking.value) return
  joining.value = true
  failure.value = undefined
  try {
    const ack = await post(path + '/accept', {}, controller.signal)
    if (controller.signal.aborted) return
    toast.push({
      tone: 'success',
      title: '已加入房间',
      message: '正在进入房间，一起跟上当前进度。',
      timeout: 3500,
    })
    await router.replace('/rooms/' + ack.room_id)
  } catch (cause) {
    if (controller.signal.aborted) return
    if (cause instanceof RoomError && cause.status === 401) account.user = null
    showFailure(cause, 'join')
  } finally {
    if (!controller.signal.aborted) joining.value = false
  }
}

onMounted(preview)
onUnmounted(() => controller.abort())
</script>

<template>
  <main class="invite-page">
    <div class="invite-spread">
      <section class="invite-main" aria-labelledby="invite-heading">
        <p class="eyebrow"><span>INVITE</span> 房间邀请</p>
        <h1
          id="invite-heading"
          ref="errorHeading"
          :tabindex="phase === 'error' ? -1 : undefined"
        >
          <template v-if="phase === 'error'">{{ failure?.title }}</template>
          <template v-else>
            {{ headlineLead }}<span class="hand">{{ headlineAccent }}<svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><path d="M2 6Q48 0 98 3" pathLength="1"/></svg></span>
          </template>
        </h1>
        <p class="lede">{{ lede }}</p>

        <article
          class="invite-pass"
          :class="{ 'invite-pass--error': phase === 'error' }"
          :aria-busy="phase === 'loading'"
        >
          <header class="pass-head">
            <span class="status-pill" :class="'status-pill--' + statusTone">
              <i aria-hidden="true"></i>{{ statusLabel }}
            </span>
            <span class="pass-label">PRIVATE VIEWING PASS</span>
          </header>

          <div v-if="phase === 'loading'" class="pass-loading">
            <span class="loading-orbit" aria-hidden="true"><i></i></span>
            <div>
              <strong>正在核对邀请凭证</strong>
              <p>确认房间是否仍在等你入座。</p>
            </div>
          </div>

          <template v-else-if="phase === 'error' && failure">
            <div class="error-summary">
              <span class="error-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg>
              </span>
              <div>
                <strong>{{ failure.detail }}</strong>
                <p>{{ failure.hint }}</p>
              </div>
            </div>
            <div class="pass-actions">
              <AppButton
                v-if="failure.recovery === 'retry'"
                :busy="checking"
                @click="preview"
              >
                {{ primaryErrorLabel }}
              </AppButton>
              <RouterLink v-else class="app-button" data-variant="primary" :to="errorPrimaryTo">
                {{ primaryErrorLabel }}
              </RouterLink>
              <RouterLink v-if="errorSecondaryTo" class="text-link" :to="errorSecondaryTo">
                先返回片库
              </RouterLink>
            </div>
          </template>

          <template v-else>
            <div class="room-line">
              <span class="room-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="5"/><path d="m10 8 5 4-5 4z"/></svg>
              </span>
              <div class="room-copy">
                <p class="room-kicker">{{ roomKicker }}</p>
                <h2>{{ roomTitle }}</h2>
                <p>{{ roomDetail }}</p>
              </div>
            </div>

            <div v-if="account.user" class="identity-row">
              <span class="account-avatar" aria-hidden="true">{{ accountInitial }}</span>
              <p>
                <small>{{ phase === 'existing' ? '当前身份' : '将以你的账号加入' }}</small>
                <strong>{{ account.user.nickname }}</strong>
              </p>
              <span class="identity-state">已登录</span>
            </div>
            <div v-else class="identity-row identity-row--guest">
              <span class="account-avatar" aria-hidden="true">?</span>
              <p><small>当前身份</small><strong>访客</strong></p>
              <RouterLink class="text-link" :to="loginLink">登录</RouterLink>
            </div>

            <div class="pass-actions">
              <RouterLink
                v-if="phase === 'existing'"
                class="app-button"
                data-variant="primary"
                :to="roomLink"
              >
                回到房间
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
              </RouterLink>
              <AppButton
                v-else-if="account.user"
                :busy="joining"
                :disabled="checking"
                @click="accept"
              >
                加入房间
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
              </AppButton>
              <template v-else>
                <RouterLink class="app-button" data-variant="primary" :to="loginLink">
                  登录后加入
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
                </RouterLink>
                <RouterLink class="text-link" :to="registerLink">还没有账号？注册</RouterLink>
              </template>
            </div>
            <p class="pass-note">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
              {{ phase === 'existing' ? '再次进入不会重复占用邀请名额。' : '邀请只对拿到链接的人开放。' }}
            </p>
          </template>
        </article>
      </section>

      <aside class="invite-scene" :class="{ 'invite-scene--muted': phase === 'error' }" aria-label="观看房间预览">
        <header class="scene-head">
          <span class="live-tag"><i aria-hidden="true"></i>{{ phase === 'existing' ? '已入座' : '正在共看' }}</span>
          <span>同一进度 · 一起理解</span>
        </header>

        <figure class="scene-frame">
          <svg viewBox="0 0 560 330" role="img" aria-labelledby="scene-title scene-desc">
            <title id="scene-title">一块正在同步播放的屏幕</title>
            <desc id="scene-desc">画面展示圆锥截面课程、共同批注和房间播放进度。</desc>
            <defs>
              <pattern id="invite-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M24 0H0v24" fill="none" stroke="#a7c8ff" stroke-opacity=".09" stroke-width=".8"/>
              </pattern>
              <radialGradient id="invite-glow" cx="36%" cy="23%" r="78%">
                <stop stop-color="#354764"/>
                <stop offset=".56" stop-color="#1a2941"/>
                <stop offset="1" stop-color="#111d30"/>
              </radialGradient>
              <linearGradient id="invite-cone" x1="0" y1=".2" x2="1" y2=".7">
                <stop stop-color="#adb1ff" stop-opacity=".42"/>
                <stop offset=".55" stop-color="#456eab" stop-opacity=".12"/>
                <stop offset="1" stop-color="#3e89ab" stop-opacity=".42"/>
              </linearGradient>
            </defs>
            <rect width="560" height="330" fill="url(#invite-glow)"/>
            <rect width="560" height="330" fill="url(#invite-grid)"/>
            <path d="M0 282c84-28 151-36 233-22 101 18 191 14 327-34v104H0Z" fill="#0a1423" fill-opacity=".44"/>
            <g transform="translate(18 12)">
              <path d="M155 245 267 58l112 187c0 26-50 45-112 45s-112-19-112-45Z" fill="url(#invite-cone)"/>
              <g fill="none" stroke-linecap="round">
                <path d="M155 245 267 58l112 187" stroke="#c8d9ff" stroke-width="1.8"/>
                <path d="M155 245a112 45 0 0 0 224 0" stroke="#c8d9ff" stroke-width="1.8"/>
                <path d="M155 245a112 45 0 0 1 224 0m-112-187v187" stroke="#91a9c7" stroke-dasharray="4 6"/>
              </g>
              <g fill="#65e3c6" stroke="#8df6dd">
                <path d="m158 157 77-38 117 14-77 39Z" fill-opacity=".12" stroke-opacity=".48"/>
                <ellipse cx="267" cy="146" rx="61" ry="19" fill-opacity=".28" stroke-width="2"/>
                <path d="m319 153 42 15h31" fill="none"/>
              </g>
              <g fill="#9de7ff" stroke="#a1dfff">
                <path d="m267 58 112 187H155Z" fill-opacity=".08" stroke-opacity=".35" stroke-dasharray="5 6"/>
              </g>
              <g fill="#e9efff">
                <circle cx="267" cy="58" r="3.4"/>
                <circle cx="155" cy="245" r="2.6"/>
                <circle cx="379" cy="245" r="2.6"/>
              </g>
              <g transform="translate(365 177)">
                <rect width="122" height="29" rx="14.5" fill="#14263a" stroke="#6b92b8" stroke-opacity=".45"/>
                <circle cx="15" cy="14.5" r="3.5" fill="#8af0d7"/>
                <text x="26" y="19" fill="#dff9f2" font-size="11" font-family="system-ui, sans-serif">04:18 平行截面</text>
              </g>
            </g>
            <g transform="translate(72 59)" fill="#dff3ff">
              <path d="m0 0 8 22 4-8 9-3Z" fill="#8ad6ff" stroke="#dff3ff" stroke-width="1"/>
              <rect x="18" y="15" width="52" height="22" rx="8" fill="#1f3c5c" stroke="#7db7dc" stroke-opacity=".6"/>
              <text x="44" y="30" fill="#d9efff" font-size="10" text-anchor="middle" font-family="system-ui, sans-serif">林</text>
            </g>
          </svg>
          <div class="player-bar" aria-hidden="true">
            <span class="play-mark"><svg viewBox="0 0 24 24"><path d="m9 7 8 5-8 5Z"/></svg></span>
            <span class="player-time">04:18</span>
            <span class="player-track"><i></i><b></b></span>
            <span class="player-duration">18:42</span>
            <span class="player-rate">1.0×</span>
          </div>
        </figure>

        <div class="floating-note floating-note--a" aria-hidden="true">
          <span>共同批注</span>
          <strong>“这里再停一下”</strong>
          <small>林 · 刚刚</small>
        </div>
        <div class="floating-note floating-note--b" aria-hidden="true">
          <span>06:32</span>
          <strong>轴截面补充</strong>
        </div>

        <div class="scene-foot">
          <div class="scene-avatars" aria-hidden="true">
            <span>林</span><span>陈</span><span class="is-you">你</span>
          </div>
          <p><strong>一起在座</strong><span>同看 · 同停 · 各自记录</span></p>
        </div>
      </aside>
    </div>

    <ul class="invite-features" aria-label="一起看方式">
      <li v-for="feature in features" :key="feature.index">
        <span>{{ feature.index }}</span>
        <div><strong>{{ feature.title }}</strong><p>{{ feature.copy }}</p></div>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.invite-page {
  width: min(calc(100% - 48px), 1160px);
  margin: clamp(34px, 6vh, 76px) auto 58px;
  overflow-wrap: anywhere;
}
.invite-spread {
  display: grid;
  grid-template-columns: minmax(0, 1.06fr) minmax(350px, .94fr);
  align-items: center;
  gap: clamp(40px, 6.5vw, 88px);
}
.invite-main { min-width: 0; padding: 6px 0; }
.eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  letter-spacing: .08em;
}
.eyebrow span {
  padding: 3px 8px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  color: var(--ink);
  background: var(--published-bg);
  font: 650 10px/1.4 monospace;
  letter-spacing: .12em;
}
h1 {
  width: fit-content;
  margin: 18px 0 12px;
  color: var(--text-accent);
  font: 400 clamp(34px, 4.4vw, 57px)/1.3 "Syncroom Title", KaiTi, cursive;
  letter-spacing: -.04em;
}
h1:focus { outline: none; }
.hand {
  position: relative;
  display: inline-block;
  margin-left: .08em;
  color: var(--ink);
  white-space: nowrap;
}
.hand svg {
  position: absolute;
  right: 0;
  bottom: -.02em;
  left: 0;
  width: 100%;
  height: .22em;
  overflow: visible;
}
.hand path {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}
.lede {
  max-width: 35em;
  margin: 0 0 25px;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.8;
}
.invite-pass {
  padding: clamp(19px, 2.4vw, 27px);
  border: 1px solid var(--divider);
  border-radius: 21px;
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--surface) 96%, var(--selection)), var(--surface));
  box-shadow:
    0 22px 50px -34px var(--button-shadow),
    inset 0 1px 0 var(--button-highlight);
}
.invite-pass--error { border-color: var(--danger-edge); }
.pass-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 27px;
  padding: 3px 10px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
}
.status-pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.status-pill--valid {
  border-color: var(--allow-edge);
  color: var(--allow-text);
  background: var(--allow-bottom);
}
.status-pill--member {
  border-color: var(--allow-edge);
  color: var(--allow-text);
  background: color-mix(in srgb, var(--allow-bottom) 68%, var(--surface));
}
.status-pill--pending {
  border-color: var(--caution-edge);
  color: var(--caution-text);
  background: var(--caution-bottom);
}
.status-pill--error {
  border-color: var(--danger-edge);
  color: var(--danger-text);
  background: var(--danger-bottom);
}
.pass-label {
  color: var(--text-muted);
  font: 600 10px/1.4 monospace;
  letter-spacing: .08em;
}
.pass-loading {
  display: flex;
  align-items: center;
  gap: 15px;
  min-height: 122px;
  padding-top: 16px;
}
.pass-loading strong { font-size: 16px; }
.pass-loading p { margin: 4px 0 0; color: var(--text-muted); font-size: 13px; }
.loading-orbit {
  display: grid;
  flex: none;
  place-items: center;
  width: 43px;
  height: 43px;
  border: 1px solid var(--divider);
  border-radius: 50%;
  background: var(--input-bg);
}
.loading-orbit i {
  width: 17px;
  height: 17px;
  border: 2px solid var(--link);
  border-right-color: transparent;
  border-radius: 50%;
}
.room-line {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 15px;
  padding: 21px 0 19px;
  border-bottom: 1px solid var(--divider);
}
.room-mark {
  display: grid;
  place-items: center;
  width: 51px;
  height: 51px;
  border: 1px solid var(--divider);
  border-radius: 16px;
  color: var(--link);
  background: var(--selection);
  box-shadow: inset 0 1px 0 var(--button-highlight);
}
.room-mark svg { width: 27px; fill: none; stroke: currentColor; stroke-width: 1.55; stroke-linecap: round; stroke-linejoin: round; }
.room-copy { min-width: 0; }
.room-kicker {
  margin: 0 0 2px;
  color: var(--text-muted);
  font-size: 12px;
}
.room-copy h2 {
  margin: 0;
  font-size: clamp(19px, 2vw, 24px);
  line-height: 1.35;
  letter-spacing: -.02em;
}
.room-copy > p:last-child {
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}
.identity-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  margin-top: 16px;
  padding: 8px 11px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: var(--input-bg);
}
.account-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  color: var(--button-text);
  background: linear-gradient(180deg, var(--button-top), var(--button-base));
  font-size: 13px;
  font-weight: 700;
}
.identity-row p { display: grid; min-width: 0; margin: 0; }
.identity-row small { color: var(--text-muted); font-size: 11px; line-height: 1.4; }
.identity-row strong { overflow: hidden; font-size: 13px; line-height: 1.5; text-overflow: ellipsis; white-space: nowrap; }
.identity-state {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--allow-text);
  background: var(--published-bg);
  font-size: 11px;
}
.identity-row--guest .account-avatar { color: var(--text-muted); background: var(--selection); }
.identity-row--guest .text-link { margin-left: auto; }
.pass-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 11px 16px;
  margin-top: 18px;
}
.pass-actions .app-button svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.text-link {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 2px 1px;
  color: var(--link);
  font-size: 13px;
  text-decoration: none;
}
.pass-note {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 14px 0 0;
  color: var(--text-muted);
  font-size: 11px;
}
.pass-note svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.error-summary {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 13px;
  min-height: 122px;
  padding: 22px 0 6px;
}
.error-mark {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border: 1px solid var(--danger-edge);
  border-radius: 13px;
  color: var(--danger-text);
  background: var(--danger-bottom);
}
.error-mark svg {
  width: 21px;
  height: 21px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.error-summary strong { display: block; font-size: 14px; line-height: 1.65; }
.error-summary p { margin: 5px 0 0; color: var(--text-muted); font-size: 13px; line-height: 1.65; }

.invite-scene {
  position: relative;
  min-width: 0;
  padding: 7px 0 4px;
  transition: opacity 220ms var(--ease), filter 220ms var(--ease);
}
.invite-scene--muted { opacity: .7; filter: saturate(.72); }
.scene-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  color: var(--text-muted);
  font-size: 11px;
  letter-spacing: .03em;
}
.live-tag {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text);
  font-weight: 650;
}
.live-tag i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ink);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ink) 15%, transparent);
}
.scene-frame {
  overflow: hidden;
  margin: 0;
  border: 1px solid #40546e;
  border-radius: 24px;
  background: #0d1726;
  box-shadow:
    0 34px 72px -42px #06101ecc,
    inset 0 1px 0 #ffffff17;
}
.scene-frame > svg { display: block; width: 100%; height: auto; }
.player-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 15px;
  border-top: 1px solid #8bb8e52b;
  color: #dbeaf9;
  background: #101e31e8;
  font: 600 10px/1 Consolas, monospace;
}
.play-mark {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: #eaf6ff;
  background: #2f7fce;
}
.play-mark svg { width: 14px; fill: currentColor; }
.player-time { color: #9de5d3; }
.player-track {
  position: relative;
  flex: 1;
  height: 3px;
  border-radius: 999px;
  background: #ffffff24;
}
.player-track i {
  display: block;
  width: 24%;
  height: 100%;
  border-radius: inherit;
  background: #74c8ee;
}
.player-track b {
  position: absolute;
  top: 50%;
  left: 24%;
  width: 8px;
  height: 8px;
  border: 2px solid #15263b;
  border-radius: 50%;
  background: #e7f6ff;
  transform: translate(-50%, -50%);
}
.player-duration { color: #9fb1c8; }
.player-rate { color: #dcecff; }
.floating-note {
  position: absolute;
  display: grid;
  gap: 1px;
  padding: 10px 12px;
  border: 1px solid #ffffff26;
  border-radius: 13px;
  color: #edf6ff;
  background: #12243ae8;
  box-shadow: 0 14px 28px -20px #000c;
  backdrop-filter: blur(12px);
}
.floating-note span, .floating-note small {
  color: #9eb6cf;
  font-size: 9px;
  line-height: 1.4;
}
.floating-note strong { font-size: 11px; line-height: 1.45; }
.floating-note--a {
  top: 28%;
  right: clamp(-18px, -1vw, 0px);
  width: 150px;
  transform: rotate(1.5deg);
}
.floating-note--b {
  bottom: 66px;
  left: 17px;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 8px;
  transform: rotate(-1deg);
}
.floating-note--b span { color: #8af0d7; font: 600 10px/1.4 Consolas, monospace; }
.scene-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 16px 3px 0;
}
.scene-avatars { display: flex; padding-left: 7px; }
.scene-avatars span {
  display: grid;
  place-items: center;
  width: 29px;
  height: 29px;
  margin-left: -7px;
  border: 2px solid var(--page-bg);
  border-radius: 50%;
  color: var(--text);
  background: var(--selection);
  font-size: 10px;
  font-weight: 700;
}
.scene-avatars span:nth-child(2) { color: var(--allow-text); background: var(--published-bg); }
.scene-avatars .is-you { color: var(--button-text); background: var(--button-base); }
.scene-foot p { display: grid; margin: 0; text-align: right; }
.scene-foot strong { font-size: 12px; }
.scene-foot p span { color: var(--text-muted); font-size: 10px; }

.invite-features {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  margin: clamp(38px, 6vh, 68px) 0 0;
  padding: 22px 0 0;
  border-top: 1px solid var(--divider);
  list-style: none;
}
.invite-features li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 13px;
  min-width: 0;
  padding: 0 clamp(16px, 2.4vw, 30px);
}
.invite-features li:first-child { padding-left: 0; }
.invite-features li:last-child { padding-right: 0; }
.invite-features li + li { border-left: 1px solid var(--divider); }
.invite-features li > span {
  padding-top: 1px;
  color: var(--link);
  font: 600 11px/1.5 Consolas, monospace;
}
.invite-features strong { font-size: 13px; }
.invite-features p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.65;
}

@media (max-width: 900px) {
  .invite-page { width: min(calc(100% - 36px), 690px); margin-top: 30px; }
  .invite-spread { grid-template-columns: minmax(0, 1fr); gap: 36px; }
  .invite-scene { width: min(100%, 610px); }
  h1 { font-size: clamp(34px, 8vw, 50px); }
}
@media (max-width: 620px) {
  .invite-page { width: calc(100% - 28px); margin: 22px auto 38px; }
  .invite-spread { gap: 28px; }
  .eyebrow { font-size: 11px; }
  h1 { margin-top: 14px; font-size: clamp(31px, 10vw, 40px); line-height: 1.35; }
  .lede { margin-bottom: 19px; font-size: 13px; line-height: 1.75; }
  .invite-pass { padding: 18px; border-radius: 18px; }
  .pass-label { display: none; }
  .room-line { gap: 12px; padding: 18px 0 16px; }
  .room-mark { width: 45px; height: 45px; border-radius: 14px; }
  .room-mark svg { width: 24px; }
  .pass-actions { align-items: stretch; gap: 8px; }
  .pass-actions > .app-button { flex: 1 1 100%; }
  .pass-actions > .text-link { justify-content: center; min-height: 36px; }
  .error-summary { padding-top: 18px; }
  .scene-frame { border-radius: 19px; }
  .floating-note--a { top: 24%; right: 8px; width: 132px; padding: 8px 10px; }
  .floating-note--b { display: none; }
  .scene-foot { padding-top: 12px; }
  .invite-features { grid-template-columns: minmax(0, 1fr); margin-top: 34px; padding-top: 4px; }
  .invite-features li, .invite-features li:first-child, .invite-features li:last-child {
    padding: 15px 0;
  }
  .invite-features li + li { border-top: 1px solid var(--divider); border-left: 0; }
}
@media (max-width: 360px) {
  .invite-page { width: calc(100% - 22px); }
  .invite-pass { padding: 15px; }
  .room-mark { width: 39px; height: 39px; }
  .scene-head > span:last-child { display: none; }
  .player-bar { gap: 7px; padding-inline: 11px; }
  .player-duration { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .loading-orbit i { animation: invite-spin .8s linear infinite; }
  @keyframes invite-spin { to { transform: rotate(360deg); } }
}
@media (prefers-reduced-motion: reduce) {
  .invite-scene { transition: none; }
}
</style>
