# DOCX 证据定位技术验证

用 Word 的正文、表格和脚注验证同一个 Reader 证据接口。探针读取有限范围的 OOXML，输出可供模型读取的 UTF-8 正文和逻辑行号索引。Reader 的输入和模型协议保持兼容。

```sh
python3 spikes/docx/verify.py
python3 spikes/docx/verify.py /path/to/new-demo-dir
python3 spikes/docx/probe.py ./example.docx /path/to/new-projection-dir
```

自检使用 Python 3.9+ 标准库和现有 Node.js。可指定新的输出目录保留合成样例、Reader 模型和三个报告文件。用 Chrome 打开 `report/report.html`，点击正文中的引用可展开并定位证据。

`source.txt` 保留正文顺序，已引用的脚注附在结尾。`locations.json` 把投影行号连回正文块、表格行列及跨列范围，或脚注 ID 和引用行。Reader 的 `location` 展示这个原文位置，`startLine` 和 `endLine` 继续校验同一份投影中的引文。

## 已核验

- 合成结构样例与一个从 Word 格式库生成并渲染的单页样例均保留了正文、跨两列的表格规则和对应的脚注。两种输入均通过 Reader 的 `--check`，并生成 HTML、Markdown 和依据附录。
- 图形内容和遗失的脚注会产生缺失记录。样例报告明确标为部分覆盖。
- 320px 和 1280px 的离线 Chrome 均可从正文跳到三个对应证据点。

## 正式适配器的边界

原型的位置是文档结构位置。逻辑行号会随抽取内容与顺序变化，Word 页码依赖排版。图形、纵向合并、嵌套表、修订和复杂版式需要后续适配或人工核对。常见遗漏的警告覆盖已实测结构，仍需扩大文件样本验证。Python 仅用于这次技术验证。
