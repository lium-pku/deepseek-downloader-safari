# DS Session Downloader

一个 Safari 浏览器插件，用于将 DeepSeek 聊天会话导出为 Markdown 文档。

## 功能

| 功能 | 说明 |
|------|------|
| **📄 导出完整对话** | 针对 DeepSeek 虚拟列表边滚动边采集整段会话，保留标题、粗体、斜体、代码块、表格等格式，导出为 `.md` 文件 |
| **✨ 通过提示词整理后导出** | 向 DeepSeek 发送预设提示词，等待回答生成完毕后自动下载为 `.md` 文件 |
| **✍️ 仅填入提示词预览** | 只把预设提示词填进输入框，不发送、不导出，方便你先预览和微调 |
| **💬 导出最后一条回答** | 直接将 DeepSeek 最新一条回复导出为 `.md`，可作为功能 2 的兜底 |
| **🗂 Obsidian 导出** | 可将导出的 Markdown 直接写入 `/Users/rainandrose/KnowledgeBases/个人知识库/download`，并可选择是否跳转到 Obsidian |
| **🧪 诊断导出** | 导出当前页面的容器识别与消息匹配诊断信息，便于在 DeepSeek DOM 变化后快速定位问题 |

### 预设提示词

- **重述（保留细节）** — 完整还原所有细节
- **总结** — 提炼核心要点与结论
- **知识点汇总** — 按主题分类整理
- **Troubleshoot 指南** — 问题→原因→解决步骤
- **执行步骤汇总** — 有序操作手册
- **Brainstorm 总结** — 保留全部 agreed ideas

---

## 安装到 Safari

Safari Web Extension 需要通过 **Xcode** 打包。以下步骤需要 macOS + Xcode（免费，App Store 下载）。

### 推荐方式：直接运行安装脚本

```bash
cd /Users/rainandrose/Projects/ds-session-downloader
./install-safari-extension.sh
```

脚本会自动：

1. 检查 Xcode / Command Line Tools 状态
2. 补齐扩展图标占位文件
3. 生成或复用 `XcodeProject/`
4. 打开 Xcode 工程

如果你已经跑过一次脚本，后续只需要在 Xcode 里重新 `Run` 即可。

### 第一步：转换为 Xcode 项目

```bash
# 进入项目根目录
cd /path/to/ds-session-downloader

# 用 Apple 提供的转换工具生成 Xcode 项目
xcrun safari-web-extension-converter ./Extension \
  --project-location ./XcodeProject \
  --app-name "DS Session Downloader" \
  --bundle-identifier com.yourname.ds-session-downloader \
  --no-open
```

执行后会在 `./XcodeProject` 目录生成一个完整的 Xcode 项目。

### 第二步：在 Xcode 中构建

1. 用 Xcode 打开 `./XcodeProject/DS Session Downloader/DS Session Downloader.xcodeproj`
2. 在 `TARGETS` 中配置以下两个 **macOS** target 的 Signing & Capabilities：
  `DS Session Downloader (macOS)`
  `DS Session Downloader Extension (macOS)`
3. 两个 target 都勾选 `Automatically manage signing`，并选择你的 Apple 账号 Team（免费账号即可）
4. 顶部运行目标选择 `DS Session Downloader (macOS)` + `My Mac`
5. 按 `⌘R` 运行，macOS 会安装并启动宿主 App

### 第三步：在 Safari 中启用

1. Safari → **设置（Preferences）→ 高级** → 勾选「在菜单栏中显示开发菜单」
2. Safari → **开发 → 允许未签名扩展程序**（每次重启 Safari 需重新勾选）
3. Safari → **设置 → 扩展程序** → 找到 *DS Session Downloader* → 勾选启用
4. 允许其访问 `chat.deepseek.com`

---

## 使用方法

1. 打开 [chat.deepseek.com](https://chat.deepseek.com) 并进入任意对话
2. 点击 Safari 工具栏中的插件图标（⬇）
3. 先确认弹窗底部显示的版本号 / 构建号是当前版本
4. 选择需要的功能并点击按钮

> **提示**：功能 2 会自动向当前对话发送提示词并等待 DeepSeek 生成完毕（最多等待 3 分钟），期间请不要关闭标签页或弹出窗口。

> **提示**：完整会话导出会在滚动过程中持续采集并拼接消息，以适配 DeepSeek 当前的虚拟列表实现。

> **提示**：如果你勾选了「导出到 Obsidian」，导出结果会通过 Obsidian 原生 URI 写入你知识库的 `download` 目录；同时可以勾选是否导出后自动跳转。

---

## 添加图标（可选）

在 `Extension/images/` 目录放置以下文件即可在工具栏显示图标：

```
Extension/images/icon-16.png
Extension/images/icon-48.png
Extension/images/icon-128.png
```

可用任何图像编辑工具（Sketch、Figma、Preview）导出对应尺寸的 PNG。

---

## 排查 DOM 选择器问题

DeepSeek 使用 React CSS Modules，类名会随每次部署变化。如果某个功能失效：

1. 先点击插件中的 **导出诊断信息**，保存 `deepseek-diagnostic-*.json`
2. 在 DeepSeek 页面打开 Safari **开发者工具 → 控制台**
3. 右键点击一条消息 → **检查元素**，查看实际 class 名
4. 编辑 `Extension/content.js` 顶部的 `SEL` 对象，更新相应选择器
5. 在 Xcode 中重新 Build & Run

如果你修改了 `Extension/` 里的源码后 Safari 里没生效：

1. 重新在 Xcode 里 `Run`
2. 完整退出再打开 Safari
3. 打开弹窗确认版本号 / build 号已经变化

---

## 文件结构

```
ds-session-downloader/
├── Extension/
│   ├── manifest.json       # 扩展配置（Manifest V2）
│   ├── content.js          # 注入 DeepSeek 页面的核心脚本
│   ├── popup.html          # 弹出窗口 UI
│   ├── popup.css           # 弹出窗口样式
│   ├── popup.js            # 弹出窗口逻辑
│   ├── background.js       # 后台脚本（最小化）
│   └── images/             # 扩展图标（需自行添加）
├── install-safari-extension.sh  # 安装 / 转换 Xcode 工程脚本
└── README.md
```
