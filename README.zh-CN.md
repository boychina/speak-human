# 说人话！ Speak Human

不要让 AI 写得越来越轻松，人类读得越来越累。

把复杂文档变成：30 秒速览、3 分钟看懂、按需查原文。阅读端优先，后续扩展写作端。不是 AI 查重或降 AI 痕迹工具。

将仓库克隆到 Agent 支持的 Skill 目录中，目录名为 speak-human，保留根目录 SKILL.md 及其相邻文件。按宿主说明重新加载 Skill。使用时直接说：“用 speak-human 解释这份文档，告诉我结论、关键关系和没说清的问题。”

本地演示（Node.js 20+）：运行 npm test，然后 npm run example，打开 .example-output/report.html。输出 Markdown 同时生成。重复执行需换输出目录。查看 [示例](examples/after.md)、[方案与路线](docs/design-notes.md)、[评测方法](evals/README.md)。

文档解析依赖宿主能力；脚本只验证结构、引用和原文摘录，不会自动保证改写正确。真实理解效率尚未测量。暂未选择开源许可证。
