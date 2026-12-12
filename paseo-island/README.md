# Paseo 小黑条

macOS 14 及以上。在屏幕顶部显示会话看板的执行中、待验收和已完成数量。橙点表示有待批准、出错或等待重试的会话。

- 默认在刘海左边。按住黑条左右拖，跨过屏幕中线就移到刘海另一侧。松手记住位置，下次登录或重新打开时恢复。
- 悬停或单击展开执行中、待验收的会话列表，提醒排在最前面。点一条用 Paseo 打开对应会话。
- 右键可以回到默认位置、打开 Paseo 或退出。退出后可从 `~/Applications/PaseoIsland.app` 重新打开。

## 安装和更新

在 Mac 安装 Xcode 命令行工具，更新本机的 `unread-count` 看板插件并执行 `paseo plugin reload unread-count`，然后在本目录执行 `./build.sh`。脚本编译并检查位置恢复，安装到 `~/Applications/PaseoIsland.app`，通过 LaunchAgent `zone.mindflow.paseo-island` 在登录时启动。

## 同步

保持 Mac 桌面版 Paseo 的侧栏开启。看板按本设备的机器和项目排除设置、子会话开关统计已连接机器，不计归档和临时搜索。只有桌面版的本机插件会收到数据，写入 `~/.paseo/board-island.json`，包括数量、执行中和待验收的会话标题、机器、项目、提醒类型及打开链接。小黑条每两秒读取一次。超过 90 秒没收到更新会变灰，显示「等待同步」。
