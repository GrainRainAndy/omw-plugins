# omw-plugins

每个目录对应一个可独立发布的工作台插件。安装需要支持独立插件的 macOS arm64 工作台，三个示例分别验证独立界面、后台服务与 SQLite 任务。

| 插件 | 版本标签 | 用途 |
|---|---|---|
| Independent View | `pure-view-v1.0.0` | 测试 React Hooks、动态分块、样式和资源 |
| Independent Backend | `format-v1.0.0` | 提供文本格式化服务，无独立视图 |
| Independent Scratchpad | `scratchpad-v1.0.0` | SQLite 便签及导出任务，依赖 Independent Backend |

使用 Scratchpad 时先安装 Independent Backend，再安装 Scratchpad，然后重启工作台。

## 开发

运行 `npm ci` 安装已锁定的工具和依赖。修改 `plugins/<目录>/manifest.json` 与源码后运行 `npm run check` 和 `npm test`。先用 `mkdir -p dist` 创建输出目录，再用 `npm exec -- omw-plugin build plugins/scratchpad dist/scratchpad` 编译示例。插件视图从 `@omw/sdk` 和 `@omw/ui-kit` 使用公开接口。普通 JS 依赖由构建工具打包。每个目录必须包含许可证和变更记录。

## 打包和发布

将发布标签的写入权限限制到维护者。每个版本提交更新清单和 `CHANGELOG.md`，再推送形如 `scratchpad-v1.0.0` 的标签。CI 检查锁文件、源码和测试，再打包、上传 draft、下载复核并发布。重试只接受同一版本的相同资产字节。

本地编译产物位于 `dist/<插件目录>/`，发布产物位于 `release/<插件标签>/`。本地打包可先运行 `mkdir -p release`，再运行 `npm exec -- omw-plugin release scratchpad-v1.0.0 release/scratchpad-v1.0.0`。两个目录均由 Git 忽略。GitHub Actions 使用相同的发布路径。

在工作台插件管理中选取本地 `.omwplugin` 文件，或粘贴该文件的公开 Release 下载地址。确认要安装的版本后重启工作台。
