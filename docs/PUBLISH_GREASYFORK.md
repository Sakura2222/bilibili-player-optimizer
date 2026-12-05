# 发布到 Greasy Fork

## 发布材料

| 项目 | 内容 |
| --- | --- |
| 脚本名称 | B站播放器显示优化 |
| 当前版本 | 0.3.1 |
| 作者署名 | Anon Tokyo (Sakura2222) |
| 作者 GitHub | https://github.com/Sakura2222 |
| 项目主页 | https://github.com/Sakura2222/bilibili-player-optimizer |
| 许可证 | MIT |
| 脚本代码 | 仓库根目录 `bilibili-portrait-player.user.js` |
| 用户操作说明 | `docs/GREASYFORK_DESCRIPTION.md` |

代码原文：

```text
https://raw.githubusercontent.com/Sakura2222/bilibili-player-optimizer/main/bilibili-portrait-player.user.js
```

说明原文：

```text
https://raw.githubusercontent.com/Sakura2222/bilibili-player-optimizer/main/docs/GREASYFORK_DESCRIPTION.md
```

## 首次发布

1. 登录你自己的 [Greasy Fork](https://greasyfork.org/zh-CN) 账号，按网站提示完成发布脚本所需的账号验证。
2. 打开「发布您编写的脚本」入口；通常可从 [新建脚本页面](https://greasyfork.org/zh-CN/scripts/new) 进入。
3. 将 `bilibili-portrait-player.user.js` 的**完整代码**粘贴到代码区域，包括最上面的 `// ==UserScript==` 到 `// ==/UserScript==`。不要连同 Markdown 的三反引号一起粘贴，不要上传整个仓库 ZIP。
4. 确认名称为「B站播放器显示优化」，版本为 `0.3.1`，语言选择简体中文；脚本类型选择普通用户脚本。
5. 在「附加信息」或说明区域选择 **Markdown**，将 `docs/GREASYFORK_DESCRIPTION.md` 的全部内容粘贴进去。这份文档已经包含作者、安装方法、开关说明、快捷键、常见问题和项目链接。
6. 预览并检查表格、链接、中文说明和许可证。首次发布的更新说明可填写：`新增弹幕时间线索识别和手动跳转，支持返回原位置；保留横竖屏放大和稍后再看适配。`
7. 确认后提交发布。发布成功后，把 Greasy Fork 生成的安装页面链接加入仓库 README，方便用户从脚本平台安装。
8. 在自己浏览器中从新发布页面安装一次，刷新普通视频页和稍后再看播放页，确认八个菜单及两个独立开关可用。

## 作者信息

代码中的 `@author` 和说明中的署名已填写为 **Anon Tokyo (Sakura2222)**，对应 GitHub 公开资料。

Greasy Fork 页面上的发布者账号由你实际登录并发布的 Greasy Fork 账号决定；代码里的 `@author` 不会自动修改网站账号资料。希望两处显示一致时，在 Greasy Fork 个人资料中使用对应昵称并填写 GitHub 主页。

## 后续更新

1. 修改源文件并提高 `@version`，例如从 `0.3.0` 改为 `0.3.1`。
2. 更新说明和 `CHANGELOG.md`，提交并推送到 GitHub。
3. 在 Greasy Fork 打开**原脚本**的更新入口，替换代码、填写更新说明并发布新版本。不要为每次更新另建脚本条目。
4. 保持 `@name` 和 `@namespace` 稳定。本项目继续使用原有命名空间 `bili-portrait-player.local`，防止已有安装被识别为另一个脚本；作者与主页通过独立元数据字段提供。

## 可选：从 GitHub 同步

Greasy Fork 提供从 URL 同步代码和附加信息的功能。首次手动发布成功后，可以在脚本的同步设置中填入上方两个 **raw.githubusercontent.com** 原文地址；附加信息格式选 Markdown，并执行一次手动同步，确认结果正确。

代码 URL 应指向 `.user.js` 原文，不要填 GitHub 的 `blob/main/...` HTML 页面。后续仍需在 GitHub 源文件中增加版本号，才能明确标识更新。

本源文件没有写死 `@updateURL` 或 `@downloadURL`。Greasy Fork 在分发代码时会设置自身的更新地址；从 Greasy Fork 安装的用户通过 Greasy Fork 获取更新。GitHub 直接安装与平台安装的更新来源可能不同，请在安装后查看油猴中的更新设置。

## 官方参考

- [Greasy Fork 元数据说明](https://greasyfork.org/zh-CN/help/meta-keys)
- [Greasy Fork 脚本规则](https://greasyfork.org/zh-CN/help/code-rules)
- [Greasy Fork 如何修改分发代码](https://greasyfork.org/zh-CN/help/rewriting)
