# 昼光补给商店与维护邮件合并验证记录

验收日期为 2026-12-10（北京时间）。商店改动的直接基线为 `b75d9a3`。浏览器通过港湾的商店按钮进入游戏，使用本机游戏服务和独立的临时 SQLite 存档。参考页单独打开，给它填入相同的展示余额，以便比较布局。

## 一、参考页与游戏画面对照

| 项目 | 实测结果 | 复核材料 |
| --- | --- | --- |
| 文件字节 | 121 对 WebP 的 SHA-256 一致，10 张直接复制，111 张复用已有文件 | [逐文件哈希](data/artwork.json) |
| 素材映射 | 84 位角色、33 项物资及货币的图片路径和品质与参考目录一致 | [核验程序](harness/artwork.py) |
| 布局 | 6 种屏幕 × 5 个柜台，30 组商品数、网格列数一致，均无货架横向溢出 | [游戏和参考页的实测坐标](data/browser.json) |
| 区块位置与尺寸 | 每组比较顶栏、页签、店长看板、快捷操作区和首件商品，150 对矩形的 x、y、宽、高取整后全部一致 | [浏览器复跑程序](harness/browser.cjs) |

桌面、平板、手机横屏和竖屏的视口分别为 1440×900、1024×768、768×1024、844×390、390×844、320×640。图片实际加载。截图来自游戏页面，展示真实存档中的体力溢出、持有角色和资源数量。参考页和游戏的比较单位为 CSS 像素。[实拍截图](images)

## 二、购买与库存

| 操作 | 浏览器与服务端回执核对 |
| --- | --- |
| 查看与取消 | 键盘聚焦显示商品说明，Enter 打开详情，Escape 返回。取消购买后金币、代币、钱包、体力及购买次数均与操作前一致 |
| 普通购买与极速直购 | 两次独立的 `shop` 回执分别扣除报价、发放金币并增加一次全店计数。极速直购跳过确认单 |
| 余额兑换 | 拦截小数与零，快速数量和最大值可用。兑换 50 代币后，钱包按服务端单价减少，代币增加 50，购买次数保持原值 |
| 体力礼包 | `use_stamina_pack` 回执使 30 点礼包减少一份，体力增加 30；超过自然上限时仍正确显示 |
| 卡牌契约 | 搜索、已拥有筛选与空结果恢复可用。兑换已拥有角色后扣除同品质万能石、增加对应同卡碎片，已售罄按钮禁用 |
| 本店补货 | `shop_refresh` 扣除服务器报价，目标柜台可再次购买，代币柜台当天计数保持原值 |
| 返回与持久化 | 补给背包支持资源、角色分类与完整背包往返。经顶栏定位兑换区，返回港湾，再重新载入游戏，已确认的余额及库存与离开前一致 |

浏览器收到 6 笔成功的经济操作回执。记录包含操作名、请求字段名和存档版本。跨北京时间零点的过期报价、零星碎片账号的归属判定，以及切页或换账号后到达的旧回执，由商店回归用例覆盖。[回执记录](data/browser.json) · [商店回归用例](../../tests/market-check.js)

## 三、全服维护邮件

北京时间 2026-12-10 起，游戏服务在账号同步时投递 `system:maintenance:2026-12-10:shop-ui`。邮件随附限定券 5 张、常驻招募券 10 张、120 体力礼包 3 个，以及宝石、芯片、奇物的初级万能强化石各 10 个。

- 在独立的 SQLite、MySQL 和 PostgreSQL 中分别验证旧账号跨上线时间、新账号首次同步、重复同步、领取六种附件、相同请求重试和使用新请求再次领取。删除已领取邮件再同步，原投递记录仍有效。[数据库用例结果](data/mail-tests.json)
- 浏览器从港湾打开邮箱，核对正文和六种附件，实际领取后逐项比对背包与常驻招募券余额，重新载入后再次核对已领取状态。第二个独立测试账号连续两次同步后仅有一封待领邮件。[邮箱实拍](images/maintenance-mail.jpg)

## 四、自动化回归

| 检查 | 结果 |
| --- | ---: |
| 按商店改动文件选取的 Node 前端回归 | 145 通过，0 失败，0 跳过 |
| 邮箱前端定向回归 | 3 通过 |
| 服务端驱动 UI 断言 | 111 通过 |
| Go 邮件及既有礼包单元测试 | 16 个具名测试节点通过 |
| 三种数据库的邮件投递及领取回归 | 34 个具名测试节点通过，0 跳过 |
| Python 发布边界测试 | 18 通过 |
| 游戏发布文件扫描 | 1,792 个文件通过 |

Node 任务由项目半 CPU 包装器串行执行，Docker 的 12 个可用逻辑核对应 6 核硬上限。首次运行中，图鉴全角色测试触及本机 Node 默认约 1 GB 的堆上限。将测试容器的 `NODE_OPTIONS` 设为 `--max-old-space-size=1650` 后，完整选中集通过。

## 五、复跑方式

在已安装仓库依赖的 Linux 构建机上，先从提交历史导出本次商店的文件清单，再运行对应的前端、服务端驱动 UI 和发布检查。

```sh
mkdir -p .tmp
git diff --name-only -z b75d9a3 HEAD | python3 -c 'import json,sys; json.dump([p for p in sys.stdin.read().split("\0") if p],sys.stdout)' > .tmp/shop-changes.json
sh scripts/build-half-cpu.sh --run --rm -e NODE_OPTIONS=--max-old-space-size=1650 -v "$PWD:/game:ro" -w /game node:24-bookworm-slim node --v8-pool-size=1 scripts/test-ui.cjs --files .tmp/shop-changes.json
sh scripts/build-half-cpu.sh --run --rm -v "$PWD:/game:ro" -w /game node:24-bookworm-slim node --v8-pool-size=1 tests/server-ui-check.js
python3 scripts/test-release.py --files .tmp/shop-changes.json
```

浏览器验收使用 Playwright 和 Edge。`SHOP_TEST_URL` 指向有独立存档的本机模拟游戏入口，演练账号需持有万能石、体力礼包和站点余额。`SHOP_REFERENCE_HTML` 指向所提供商店目录的 `index.html`。`SHOP_EVIDENCE_DIR` 可指定本次截图和坐标输出目录。

```powershell
python docs/pr-daylight-supply-shop/harness/artwork.py (Split-Path -Parent $env:SHOP_REFERENCE_HTML)
node docs/pr-daylight-supply-shop/harness/browser.cjs
```
