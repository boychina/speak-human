# PDF 证据定位技术验证

这个自检生成两页合成 PDF。第一页同时排版日常派送规则和周六例外，第二页只有一张图像。整页文本提取会按行把两栏交错读取。使用已知列边界逐栏提取，可以保留左栏到右栏的阅读顺序。

```sh
python3 -m pip install -r spikes/pdf/requirements.txt
python3 spikes/pdf/verify.py
python3 spikes/pdf/verify.py /path/to/new-demo-dir
```

指定新目录时会保留合成 PDF、UTF-8 投影、位置索引、Reader Model 和三份报告。索引记录投影行号、PDF 页码、栏位及包围框。包围框使用左上角坐标，顺序是左、上、右、下，单位为点。自检用每个包围框重新读取原文，并将两栏的引文交给现有 Reader CLI 校验。用 Chrome 打开 `report/report.html` 可以展开两处依据。

图片页标记为部分覆盖，报告说明该页无法核验。没有已知栏位时记录阅读顺序待确认。探针只生成和处理这份合成样例。自动分栏、OCR、复杂表格和多语种留待正式适配器验证。Python 依赖仅用于技术验证。[pdfplumber 页面坐标与提取 API](https://github.com/jsvine/pdfplumber#extracting-text)
