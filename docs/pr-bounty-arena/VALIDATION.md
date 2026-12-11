# 赏金竞技场复刻验证

验证日期为 2026-12-10（北京时间）。本次增量基线为 `5ab902f105a924071b8be7d8e4fd61525f1a81e1`。浏览器通过游戏目录的赏金竞技场入口加载正式 HTML、样式、脚本和美术资源。测试夹具在页面内提供账号、赛事与操作回执，使用游戏的 `Store.applyState`、`Store.mutate` 和共享战报播放器。线上账号与生产数据库未参与验证。

## 布局与原图

同一浏览器分别打开参考 HTML 和游戏页面，读取实际网格与阵位卡宽。下表的卡宽使用 CSS 像素，工作区两列时名册位于右侧，一列时名册位于三队之后。五个分页在三档尺寸均无横向页面溢出。[两版测量原始数据](layout.json)

| 窗口 | 工作区列数 | 每排阵位 | 每排名册 | 参考卡宽 | 游戏卡宽 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1440 × 900 | 2 | 6 | 3 | 160.2 | 160.2 |
| 768 × 1024 | 1 | 6 | 6 | 108.5 | 108.5 |
| 390 × 844 | 1 | 3 | 4 | 110.7 | 110.7 |

10 张专用图标和 1 张竞技场全景共 4,018,051 字节，均与参考目录 `assets/arena-v2/` 的同名文件逐字节相同。角色立绘与回放暂停图标沿用仓库已有素材。从仓库根目录执行 `sha256sum -c docs/pr-bounty-arena/artwork.sha256` 可复核纳入游戏的原图。[完整哈希](artwork.sha256)

## 交互与数据

| 检查 | 实测结果 |
| --- | --- |
| 编队与报名 | 浏览器完成跨队点击交换、桌面鼠标拖放、390 像素窗口触屏拖放、撤销和均衡配队。点击保存后三队读取到新版本。 |
| 筛选与兑换 | 切换到宝箱分类并兑换一份，余额由测试服务回执的 7,600 更新为 4,600。回归用例另覆盖换满中断与切换账号。 |
| 历史战报 | 测试账号位于红方并以 2∶0 获胜，胜负标记正确。第三局按钮禁用，第一局支持调速、暂停、继续、跳过后返回，以及播放中直接返回。 |
| 资源与页面错误 | 三档视口加载实际图片。浏览器未报告图片请求失败或未捕获的脚本异常。 |
| 回归 | 8 个 Node 测试文件共 91 项通过，0 失败、0 跳过。用例包括截止与锁阵、版本冲突、读取失败保留草稿、重复请求合并、跨账号隔离及回放竞态。 |
| 发布检查 | `python scripts/test-release.py` 选中的 22 项 Python 检查全部通过。发布扫描通过 1,780 个文件，包括本次加入的竞技场 PNG。 |

## 复现

在仓库根目录运行以下命令复核 Node 用例。此次使用共享包装脚本，容器 CPU 上限为 6 核。

```sh
sh scripts/build-half-cpu.sh --run --rm -v "$PWD:/game:ro" -w /game node:24-bookworm-slim \
  node --v8-pool-size=1 --test --test-concurrency=1 \
  tests/bounty-check.js tests/navigation-check.js tests/layout-check.js tests/optimization-check.js \
  tests/player-feedback-check.js tests/battle-menu-check.js tests/battle-formation-check.js tests/tower-check.js
```

上述命令使用仓库安装好的 npm 依赖。浏览器复现使用 Playwright 和 Chromium。启动 `python scripts/preview.py --port 8080`，在另一终端运行 `node docs/pr-bounty-arena/harness/browser.cjs`。`PLAYWRIGHT_MODULE` 可指定本机 Playwright 模块，`BOUNTY_BROWSER=msedge` 可选用 Edge。设置 `BOUNTY_REFERENCE` 为参考版 `index.html` 的路径会同时测量两页并断言卡宽一致。脚本将本轮截图写入 `images/`，将测量结果写入 `layout.json`。[浏览器验证脚本](harness/browser.cjs)
