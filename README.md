# Mathesis 公开试用版

网页由 GitHub Pages 发布，账号、发帖和回复由 GitHub Discussions 管理。读者可从题卡回到文献出处，也可以带着题号进入讨论。

- [公开网页](https://wzawza050801.github.io/mathesis-preview/)
- [讨论区](https://github.com/WZAwza050801/mathesis-preview/discussions)

## 预览与更新

在本目录执行 `python -m http.server 8000 --bind 127.0.0.1`，然后打开 [本机预览](http://127.0.0.1:8000/)。站点从 `main` 根目录发布，网页资源和导航使用项目内相对路径。

内容维护使用 `data/catalog.json`。题号 `uid` 和新闻 `id` 用于生成永久链接。新闻条目保存发布日期、摘要、正文和原始出处，可用 `problem_id` 关联题卡。题卡可用 `discussion_url` 关联同一仓库的讨论帖。导入前核对编辑已确认的公开范围，尤其是新闻草稿和作者信息。

`Q-A`、合成来源和标为「演示新闻」的条目来自项目试用夹具。公式使用随站发布的 KaTeX 资源，MIT 许可见 `assets/katex/LICENSE`。

已完成公开发布的题库批次可通过以下命令接入。`--sha256` 使用经核对的公开导出文件摘要，`--release` 使用对应发布记录链接。工具只输出题卡公开字段，按题号保留现有关联讨论。

```console
python tools/import_public_catalog.py approved-public-view.jsonl --release https://doi.org/RELEASE-DOI --sha256 APPROVED-EXPORT-SHA256
```

## 讨论

公开讨论可以直接浏览。发帖和回复需要登录 GitHub。网页上的「开放问题」「证明与反例」「题面纠错」「站务公告」分别链接到 GitHub 的 Ideas、Show and tell、Q&A、Announcements。发表时请写上题号和题卡链接。数学核验和档案发布状态由题库维护者记录。
