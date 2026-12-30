# 同幕 Syncroom 前端

同幕 Syncroom 的 Web 前端，基于 Vue 3 和 TypeScript 构建，提供片库浏览、同步观影房间、实时聊天、画面批注、笔记和后台管理等界面。

后端仓库：[KokoHere02/syncroom](https://github.com/KokoHere02/syncroom)

## 功能

- 账号：登录、注册、找回密码、个人空间与偏好设置
- 片库：公开/私有片库、搜索筛选、视频上传、收藏与合集
- 房间：创建房间、邀请加入、成员与权限管理、换片、归档回看
- 同步观看：播放/暂停、拖动、倍速、断线重连与同步状态提示
- 实时互动：文字聊天、时间点提问、画面批注、语音、摄像头、屏幕共享
- 笔记：时间锚点笔记、笔记分享与导出
- 管理后台：内容、用户、房间、目录、举报、规则、统计与审计
- P2P 播放：本地视频分享与播放

## 技术栈

- Vue 3、TypeScript、Vite
- Vue Router、Pinia
- Reka UI、原生 CSS
- ArtPlayer、hls.js
- Konva、vue-konva
- LiveKit Client
- hash-wasm

## 环境要求

- Node.js 20.19+ 或 22.12+
- npm 10+
- 后端服务（默认地址 `http://127.0.0.1:8083`）
- 现代浏览器（支持 WebRTC、Service Worker、MSE）

## 配置

开发代理地址通过环境变量 `SYNCROOM_BACKEND_URL` 指定，默认值为 `http://127.0.0.1:8083`。

可选的构建时变量：

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `VITE_RECOVERY_CONTACT` | 找回密码页面展示的联系方式 | `平台管理员` |
| `VITE_SYNC_SOFT_MS` | 同步轻度纠偏阈值（毫秒） | `80` |
| `VITE_SYNC_HARD_MS` | 同步重度纠偏阈值（毫秒） | `700` |

## 开发

```bash
npm ci
npm run dev
```

前端默认运行在 `http://127.0.0.1:5173`，开发服务器会将 `/api` 和 `/ws` 代理到后端服务。

## 构建

```bash
npm run typecheck
npm run build
npm run preview
```

## 部署

仓库提供多阶段 `Dockerfile`：使用 Node 构建静态文件，再由 Nginx（监听 `83` 端口）托管，支持 SPA History 路由回退。

生产环境需由外层 Nginx 提供 HTTPS，并将 `/api`、`/ws` 反向代理到后端；WebSocket 代理需保留 `Upgrade` 和 `Connection` 请求头。

## 相关仓库

- 后端：[https://github.com/KokoHere02/syncroom](https://github.com/KokoHere02/syncroom)
- 后端设计文档：[https://github.com/KokoHere02/syncroom/tree/main/md](https://github.com/KokoHere02/syncroom/tree/main/md)
