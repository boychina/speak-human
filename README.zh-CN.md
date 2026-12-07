# 说人话！ Speak Human

不要让 AI 写得越来越轻松，人类读得越来越累。

把复杂文档变成：30 秒速览、3 分钟看懂、按需查原文。阅读端优先，后续扩展写作端。不是 AI 查重或降 AI 痕迹工具。

将仓库克隆到 Agent 支持的 Skill 目录中，目录名为 speak-human，保留根目录 SKILL.md 及其相邻文件。按宿主说明重新加载 Skill。使用时直接说：“用 speak-human 解释这份文档，告诉我结论、关键关系和没说清的问题。”

本地演示（Node.js 20+）：运行 npm test，然后 npm run example，打开 .example-output/report.html。输出 Markdown 同时生成。重复执行需换输出目录。查看 [示例](examples/after.md)、[方案与路线](ROADMAP.md)、[评测方法](evals/README.md)。

文档解析依赖宿主能力；脚本只验证结构、引用和原文摘录，不会自动保证改写正确。真实理解效率尚未测量。暂未选择开源许可证。

## V0.1.1 精简优先
默认中文速览最多 150 字符、主阅读区最多 600 字符（英文 65/260 词），不重复解释图，HTML 默认折叠细节与依据，Markdown 分成 report.md 和 evidence.md（一起分享）。需求澄清优先保留待拍板事项及原文建议，不把待定项写成已确认规则。超限程序拒绝渲染；不得为了短删掉关键条件。

## V0.2 开发预览

新版 [Reader Model](references/model-v2.md) 支持事实与建议状态、冲突证据和带修复提示的校验，兼容 v1 模型。查看 [需求澄清示例](examples/requirements/report.md) 和 [20 份合成文档及评测命令](evals/README.md)。

个人试用时，给 Agent 一份你正在读的文档和一个要解决的问题，例如「用说人话解释这份需求，告诉我哪些决定会挡住开发，生成可查原文的 HTML」。在项目会话里可以直接让 Agent 使用仓库根目录的 `SKILL.md`。读完后，把最想改的一处和你原本期待看到的说法告诉 Agent，就可以用同一份材料重跑对比。
