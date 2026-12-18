# 项目 Bots · Orca Bot Projects

在 Orca 右侧栏按项目查看本机 Bot、活跃会话和关联工作区。点击 Bot 打开主聊天，展开后可跳到支线会话或窗口。支持搜索、拖动分组、排序和右键改名。切到「消息流」可查看同一项目内的编排消息摘要。

**适用环境**　macOS、Orca ≥ 1.4.304、默认本地配置和可用的 `orca` CLI。验证环境为 Orca 1.4.310。界面为简体中文。暂不支持远端 Bot、多配置或其他系统。插件依赖 Orca 内部数据库结构，升级后可能需要适配。

## 安装 v1.4.1

在 Orca 的「设置 → 插件」启用插件系统。选择以下一种方式安装。若已安装同名插件，先核对来源与版本，避免重复加载或降级。

**从 GitHub 安装**（需要 Git）

```sh
orca plugin install marvellouspizza/orca-bot-projects@v1.4.1 --json
```

**从 [ZIP 安装包](https://github.com/marvellouspizza/orca-bot-projects/releases/download/v1.4.1/bot-projects-v1.4.1.zip) 安装**（无需 Git）

将安装包和 [SHA-256 校验文件](https://github.com/marvellouspizza/orca-bot-projects/releases/download/v1.4.1/bot-projects-v1.4.1.zip.sha256) 放在同一空目录，进入该目录后执行以下命令。保留解压目录，供本地更新使用。

```sh
shasum -a 256 -c bot-projects-v1.4.1.zip.sha256 &&
unzip bot-projects-v1.4.1.zip &&
orca plugin install "$PWD/bot-projects" --json
```

首次安装会返回 `approval_required`（退出码 3）。请先阅读下方权限说明，核对来源、版本和授权范围，信任后执行返回的 `error.data.command`。指纹由 Orca 根据本次安装生成。

## 验证和卸载

运行 `orca plugin list --json`，确认版本为 `1.4.1`，无需再次授权。打开右侧栏机器人图标「项目 Bots」，点击刷新。只显示存在本地 Bot 的项目，未绑定的 Bot 单独列出。若没有本地 Bot，空列表是正常的。展开 Bot 后，点「另有 N 个会话」查看历史。

按安装来源选择相应的卸载命令，先在列表中核对插件标识。

| 来源 | 卸载命令 |
| --- | --- |
| GitHub | `orca plugin uninstall marvellouspizza.bot-projects --json` |
| ZIP 或本地目录 | `orca plugin uninstall local.bot-projects --json` |

## 权限和数据

这是社区插件，使用 `trusted-worker`，在独立 Node.js 进程中以当前用户权限运行。下面列出的 Orca 权限不能限制该进程对系统的全部访问。

- `workspace:read`、`agent:read` 用于读取本机工作区和智能体状态。插件还调用 Orca CLI 查询聊天列表和状态，点击时打开聊天或切换工作区。CLI 返回的预览不会保存。
- 插件只读查询 `profile-state.db`、`agent-session-domain.db` 和 `orchestration.db` 中的项目、Bot、会话归属、工作区关系与任务标题等元数据。使用 macOS 的 `sips` 临时缩放本地头像。
- 消息流按项目匹配收发双方，最多取最近 1,000 条候选记录，展示时间、状态和经过遮盖的主题。不会查询邮件正文。主题、标题和名称仍可能含敏感信息，分享截图前请检查。
- `storage:own` 保存分组、排序、折叠偏好和别名及对应标识。改名仅影响面板。插件不写配置数据库，不发送消息、派工或上传数据。

## 从源码构建

使用 Git 和 Node.js 24。运行代码是原生 ES 模块和 HTML，无需安装 npm 依赖或编译。在干净的签出目录执行以下步骤。最后一条命令将当前提交中的运行文件、文档和许可打成 ZIP。

```sh
git clone --branch v1.4.1 https://github.com/marvellouspizza/orca-bot-projects.git
cd orca-bot-projects
node --test *.test.mjs
orca plugin validate . --json
orca plugin check . --json
git archive --format=zip --prefix=bot-projects/ -o bot-projects-v1.4.1.zip HEAD -- \
  orca-plugin.json worker.mjs metadata.mjs sessions.mjs messages.mjs titles.mjs \
  panel/index.html README.md LICENSE
```

[MIT 许可](LICENSE) 适用于本仓库中的插件代码和文档。Orca 和 macOS 系统工具由用户自行安装。
