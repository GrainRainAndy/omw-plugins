# omw-plugins

Oh My Workbench 的独立插件适用于 macOS arm64。插件所需宿主 API 版本见下表。

| 插件 | 版本标签 | 宿主 API | 用途 |
|---|---|---|---|
| 日程 | `calendar-v1.0.0` | 1.1 | 本地日程、重复会议与提醒 |
| 快捷入口 | `launcher-v1.0.0` | 1.1 | 打开视图、常用应用和文件夹 |
| 待办 | `todo-v1.0.0` | 1.1 | 待办列表、完成状态和详情 |
| 清华校园 | `connect-to-thu-v0.1.7` | 1.3 | 学堂课程、作业、课件、通知和课表 |

在工作台的插件管理中选择 Release 里的 `.omwplugin` 文件，确认后重启。独立版本沿用随包插件标识，因此已有窗格和数据可继续使用。

## 开发与发布

运行 `npm ci`、`npm run check` 和 `npm test`。可以用 `mkdir -p dist` 和 `npm exec -- omw-plugin build plugins/calendar dist/calendar` 构建日程。

每次发布更新清单版本与 `CHANGELOG.md`，再推送形如 `calendar-v1.0.0` 的标签。CI 执行构建、上传 draft、下载复核及发布。最终产物位于 `release/<插件标签>/`。
