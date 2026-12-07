# 开发路线

| 阶段 | 交付与验收 |
| --- | --- |
| 0 工程核验 | 对照远端 main，运行基线测试、CLI 和浏览器检查，建立 PR CI 与可复现记录。 |
| 0.2 信息理解 | 兼容旧 Reader Model，增强状态、优先级、证据和冲突协议。预算覆盖默认输出，模型复核近义重复与保真。验证五类文档与需求澄清、离线证据阅读和 20 例评测。 |
| 0.3 文档理解 | 统一解析 Markdown、TXT、DOCX、PDF、HTML、PPTX 和必要表格，显式标记缺失。验证长文全局整合、多读者与多文档来源冲突。 |
| 0.4 视觉解释 | 独立图解协议、确定性布局、图形与语义检查、可访问替代与降级。 |
| 1.0 Reader | 真实读者价值验证后，复用 Core 和 Renderer 提供导入、渐进阅读、证据对照、互动、问答和导出。 |
| 1.1 Writer | Reader 验证后，提供带证据的文档体检、具体修改建议、对比和发布前质量检查。 |

0.2 评测比较原文、普通摘要和 Speak Human。待验证目标为原文任务耗时降低 50%、理解准确率高于普通摘要、关键事实保留率和图解语义正确率至少 95%、虚构关键事实为零。自动化检查、Agent 判读和真实读者结果分别记录。详见 [评测](evals/README.md) 和 [开发任务](docs/development.md)。

## 当前进度

- 阶段 0 的基线和 CI 已验证。 [阶段 0 草稿 PR](https://github.com/boychina/speak-human/pull/3)
- V0.2 的工程与离线材料评测已验证，发布验收还缺真实读者的 A/B/C 答卷。三组离线材料已备齐。 [V0.2 草稿 PR](https://github.com/boychina/speak-human/pull/4)
- V0.3 已完成 DOCX 和 PDF 的证据定位技术验证。正式适配器开发等待 V0.2 验收。 [V0.3 技术验证草稿 PR](https://github.com/boychina/speak-human/pull/5)
