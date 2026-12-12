# CatMusic Desktop 第三方说明

CatMusic Desktop 的原创代码与文档采用仓库根目录的 **PolyForm Noncommercial 1.0.0**，仅限非商业使用。

## 字体

- **MiSans**：© 小米科技，随应用内置 `src/renderer/src/assets/fonts/MiSans-Regular.otf`，用于改善中文界面观感。MiSans 由小米免费提供，使用与分发请遵循小米发布的 MiSans 字体许可：<https://hyperos.mi.com/font/misans/>。

## 依赖

桌面版通过 npm 依赖使用 Electron、React、Vite、Zustand、music-metadata 等第三方组件，各自保留其原始许可证，详见 `node_modules` 中各包的 `LICENSE`。

## 登录与第三方组件

- **qqmusic-api-enhanced**（MIT AND Apache-2.0）：用于 QQ 音乐扫码登录与账号歌单读取，源码与许可见 <https://github.com/Cosmosuperbaka/qqmusic-api-enhanced>。
- **qrcode-generator**（MIT）：用于把网易云登录地址绘制为本地二维码 SVG，源码与许可见 <https://github.com/kazuhikoarase/qrcode-generator>。
- 扫码登录凭证只在主进程使用，并通过 Electron `safeStorage`（Windows DPAPI）加密后保存在本机 `auth.json`；应用不会上传账号密码或登录凭证。

## 在线音乐

在线搜索、试听与下载仅调用各平台公开接口，音频与歌词版权归原平台及权利人所有。应用不缓存或再分发受版权保护的内容，是否可播放取决于平台返回的公开地址。
