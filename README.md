# sui-copilot

**sui-copilot 是随手记的 AI 记账助手。** 账本、分类和报表都还在随手记里，你只需要有一个随手记账号；这个工具负责把「记账」这一步变简单。

在网页或手机快捷指令里说一句「今天午饭 35 元」，AI 会自动填好金额、分类、账户这些随手记要求的字段，直接记进你的账簿。拿不准的记录（比如「花了三百多」）会先停下来等你确认，不会乱记。

> **个人使用项目**：本项目为个人本地使用设计，没有管理员登录和公网防护，**请勿部署到公网**。详见下方[安全边界](#安全边界)。

## 界面预览

电脑端与手机端并排预览，点击图片可查看原图。

<table>
  <tr>
    <td width="73%" valign="top">
      <strong>电脑端</strong>
      <p>录入账目、浏览记录，核对或修改解析结果；需要确认的记录会说明原因。</p>
      <a href="docs/screenshots/ui-desktop.png">
        <img src="docs/screenshots/ui-desktop.png" alt="电脑端记账与记录详情" width="100%">
      </a>
    </td>
    <td width="27%" valign="top">
      <strong>手机端</strong>
      <p>手机浏览器也能直接记账。</p>
      <a href="docs/screenshots/ui-mobile.png">
        <img src="docs/screenshots/ui-mobile.png" alt="手机端记账与记录列表" width="100%">
      </a>
    </td>
  </tr>
</table>

<details>
  <summary>查看配置界面：账本、AI 服务商与模型设置</summary>
  <p>
    <a href="docs/screenshots/ui-settings.png">
      <img src="docs/screenshots/ui-settings.png" alt="账本、AI 服务商与模型配置" width="100%">
    </a>
  </p>
</details>

## 它能做什么

- **一句话记账**：手机快捷指令或网页里发一句话，后台解析成金额、分类、账户等字段，字段明确的自动写入随手记。
- **外部程序记账**。脚本或 AI 助手可直接提交已解析的账目，查询写入状态。[HTTP API 和 MCP 接入](docs/operations.md#外部程序提交结构化账目)
- **拿不准的不乱记**：金额模糊（比如「三百多」）或分类不确定的记录会停下来，网页上显示需要确认的原因，等你确认后再提交。
- **模型服务随便换**：支持 OpenAI、OpenRouter 或其他 OpenAI 兼容的服务，在网页配置里切换，API Key 只写不读。
- **账目都在随手记**：本地只保存草稿和处理状态，最终账目写进你的随手记账簿；本地已入账记录按保留期每天自动清理。
- **电脑手机都能用**：界面自适应屏幕，手机浏览器直接操作。

## 快速开始

### 下载运行

正式版本在 [GitHub Releases](https://github.com/nov12/sui-copilot/releases) 下载，发布包内已嵌入网页，不需要安装 Go 或 Node.js。没有 Release 时，请使用下方的源码构建方式。

| 设备或系统 | 选择的压缩包后缀 |
| --- | --- |
| Windows | `windows-386.zip`（32 位 x86）、`windows-amd64.zip`（64 位 x86）、`windows-arm64.zip` |
| Linux / x86 软路由 | `linux-386.tar.gz`（32 位 x86）、`linux-amd64.tar.gz`（64 位 x86） |
| ARM 路由器、开发板 | `linux-armv5.tar.gz`、`linux-armv6.tar.gz`、`linux-armv7.tar.gz`、`linux-arm64.tar.gz` |
| 其他 Linux 设备 | `linux-loong64.tar.gz`、`linux-ppc64le.tar.gz`、`linux-riscv64.tar.gz`、`linux-s390x.tar.gz` |
| macOS | `darwin-amd64.tar.gz`（Intel）、`darwin-arm64.tar.gz`（Apple Silicon） |
| FreeBSD | `freebsd-amd64.tar.gz`、`freebsd-arm64.tar.gz` |

文件名均以 `sui-copilot-` 开头，压缩包只包含对应平台的程序；配置示例保留在仓库。先用 `SHA256SUMS` 校验，再解压；首次安装需要配置示例时，从所下载版本的 tag 页面获取 `sui-copilot.toml.sample`。路由器需运行兼容的系统并有足够的内存和可写存储；MIPS/MIPSEL 不受当前数据库依赖支持。ARM 版本选择和安装步骤见[下载与平台说明](docs/development.md#下载与平台)。

### 源码构建

需要安装 [Go](https://go.dev/)、[Node.js](https://nodejs.org/) 和 [Task](https://taskfile.dev/)：

```sh
task setup
task build
```

构建会把网页打包进程序，之后只需要一个可执行文件，不用单独部署前端。

网页标题上方与 `SUI COPILOT` 同行直接显示当前运行版本（如 `v0.2.3`），点击版本文字可手动检查新版；服务启动后及每 6 小时也会自动后台检查。有新版时，在页面最上方、标题区域之前显示通栏横幅，提供“查看更新详情”和独立的“立即更新”按钮。以 root 运行且已注册到当前二进制的 systemd / OpenWrt 服务支持网页更新，复用 CLI 的下载、SHA-256 校验、替换和重启流程；更新期间按钮禁用，确认新版本启动后自动刷新网页。其他运行方式会明确提示使用 `sui-copilot update` 并手动重启，不会假装更新成功。“已是最新版本”和“记录列表已刷新。”仍使用页面顶部的短暂浮动提示；其他操作结果显示在页面底部，成功提示几秒后自动消失，错误提示保留到手动关闭。

命令行所有入口统一使用单横线短选项、双横线长选项，短长写法等价：

| 命令 | 参数 |
| --- | --- |
| 启动服务 | `-a` / `--addr`、`-c` / `--config`、`-d` / `--data-dir`、`-D` / `--debug`、`-v` / `--version` |
| `service install` | `-c` / `--config`、`-a` / `--addr`、`-d` / `--data-dir` |
| `update` | `-c` / `--check`、`-v` / `--version vX.Y.Z`、`-r` / `--repo owner/name` |
| 所有命令 | `-h` / `--help` |

注意：根命令的 `-v` 显示版本并退出，`update -v vX.Y.Z` 指定目标版本；`-d` 是数据目录，`-D` 是调试开关。短选项需分开写，不合并。拒绝 `-version`、`-config`、`--v`、`--c` 等不规范写法。`service` 的安装参数仅适用于 `install`，其他服务管理子命令不接受这些无效参数。生成的服务定义始终保存规范的 `--name=value` 长选项。可用 `service -h`、`service install -h` 和 `update -h` 查看子命令帮助。帮助和根命令版本查询不会读取配置或启动服务。

首次安装时可复制示例配置，然后启动服务。把 `<os>-<arch>` 换成实际平台，例如 `linux-amd64`。

```sh
mkdir -p bin
cp sui-copilot.toml.sample bin/sui-copilot.toml
./bin/sui-copilot-<os>-<arch> --config ./bin/sui-copilot.toml
```

1. 在浏览器打开 `http://127.0.0.1:8080`，点击「登录随手记」并输入随手记账号和密码。
2. 登录后在「配置」里选择目标账簿，点击「同步当前账簿分类」，并填写模型服务配置。
3. 会话失效时，点击网页上的「重新登录」即可恢复，服务即时使用新会话。密码只用于本次登录，会话加密保存在数据目录。

日常配置、手机快捷指令、接口细节见[运行文档](docs/operations.md)。

### 服务管理与自动升级

在 OpenWrt（procd）或 systemd 系统上，可以注册成系统服务，开机自启、异常退出自动拉起：

```sh
sudo ./sui-copilot-<os>-<arch> service install --config /opt/sui-copilot/sui-copilot.toml
sudo ./sui-copilot-<os>-<arch> service status
```

之后用同一二进制即可升级到最新版本；已注册服务时会自动重启生效：

```sh
sudo ./sui-copilot-<os>-<arch> update
```

详见[服务管理与升级](docs/operations.md#服务管理与升级)。

## 版本

版本号来自 git tag，格式为 `vX.Y.Z`，构建时写入程序：

```sh
./bin/sui-copilot-<os>-<arch> --version
```

只有推送版本 tag 才会触发发布构建，普通 push、PR 不运行构建。Linux、macOS、FreeBSD 提供 `.tar.gz`，Windows 提供 `.zip`，压缩包只包含程序，`SHA256SUMS` 校验压缩包。本地和 CI 共用发布构建入口。发布说明取自 [CHANGELOG](CHANGELOG.md) 中对应版本的条目，按功能变化、修复和升级注意事项整理，并附完整比较链接。详见[开发与发布](docs/development.md)。

## 文档

- [运行、配置与接口](docs/operations.md)
- [开发与发布](docs/development.md)
- [随手记接口指南](docs/API_GUIDE.md)

## 安全边界

网页登录连接的是随手记账号。sui-copilot 按个人单用户场景设计，默认只监听 `127.0.0.1:8080`。请只在个人设备或可信内网运行。从其他设备访问时，请使用带认证且保留原始 `Host` 的 HTTPS 反向代理。请勿把端口直接暴露到公网。真实随手记写入前需要受控验收。

## 生成方式声明

本项目的代码和文档全部由 AI 编程助手（Codex）编写，**未经过人工审核**。虽然经过了自动化测试（Go 测试、前端类型检查与构建），但不保证功能、安全性和随手记接口行为的正确性。使用前请自行审查和验证，尤其是涉及真实随手记账簿写入的功能。

## 目录

```text
cmd/sui-copilot/            sui-copilot 启动入口
internal/accounting/        草稿、解析和校验
internal/httpapi/           API 和静态资源入口
internal/llm/               OpenAI-compatible Chat Completions 客户端
internal/security/          AES-GCM 凭证封装
internal/selfupdate/        GitHub Release 自升级
internal/service/           procd/systemd 服务管理
internal/store/             SQLite 连接、迁移和查询
internal/sui/               随手记 HTTP 适配器
web/                        Vue 3 + TypeScript 前端
```
