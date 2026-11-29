# R1 接力配送全链路测试报告（生产环境实测）

## 测试结论与订单概况

本次测试在生产环境 da（www.lindabang.cn）用真实商户、骑手与顾客账号，完整跑通「商户无法自送 → 邻达帮自营骑手送至校园交接点 → 拾光传信者接力送达」的 R1 链路。订单最终状态为 Delivered，配送字段快照与业务预期一致，**交接码校验与货到付款（COD）收款均正常**。

| 项目 | 内容 |
| --- | --- |
| 订单号 / ID | KHPK2YHRV6G8GEWR / 232 |
| 订单状态 | Delivered（已送达） |
| 配送路线 | R1 · 校园交接点：南门交接点 |
| 收货信息 | A 区 1 号楼 |
| 商品金额 | ¥25.00 商品 + ¥2.00 运费 = ¥27.00 |
| 支付方式 | cash-on-delivery（货到付款），Settled 2700 分 |
| 配送方案 | deliveryPlan=owned，handoverMode=to_campus_rider |
| 最终骑手 | deliveryStaffId=7（r1-test-rider） |

| 关键指标 | 结果 |
| --- | --- |
| COD 实收 | ¥27.00（2700 分，PaymentSettled） |
| 骑手分成 | ¥2.00（200 分，送达实时入账） |
| 交接码 | 1164（第二段起送强校验） |
| 截图 | 14 张（商户 / 骑手 / 顾客三端） |

## 测试环境与账号

| 角色 | 账号 | 接入方式 | 说明 |
| --- | --- | --- | --- |
| 顾客 | r1-test-customer@local.dev | shop-api（Bearer + channel token） | 下单、查看订单进度 |
| 商户 | tmp-merchant-test@local.dev | admin-api（CampusMerchant 权限） | 接单、无法自送、出餐 |
| 邻达帮骑手 | r1-test-rider@local.dev | shop-api（customer id 7） | 第一段自营配送 + 第二段接力（测试账号复用） |

渠道：t21 / token 3sx2ru3yfazo4dztxwap；商户后台 https://www.lindabang.cn/guanli/ ，骑手与顾客端 https://www.lindabang.cn/waimai/ 。

## 流程节点（含时间戳）

1. **19:13:42 · 顾客下单并完成 COD 支付登记**：R1 路线、A 区 1 号楼；订单进入待接单（pending_merchant），入厅快照一次写全。
2. **19:13–19:14 · 商户接单 → 无法自送转邻达帮 → 出餐**：接单后进入备餐中；选择「无法自送，转邻达帮」后 deliveryPlan=owned；出餐后进入自营任务池（owned_pool）。
3. **19:14:49 · 邻达帮骑手接自营单并取货**：owned_pool → owned_dispatched → 取货（pickedUpAt 落库）。
4. **19:14:55 · 邻达帮骑手送达南门交接点，订单入厅**：hallStatus=open，第一段任务结清、骑手侧 deliveryStatus 清空，生成交接码并通知顾客。
5. **19:15 · 拾光传信者在大厅抢单 → 校验交接码起送**：抢单后重新签发交接码（最终 1164），起送必须输入正确交接码，否则拒绝。
6. **19:15:23 · 拾光传信者送达并完成 COD 收款**：deliveredAt 落库；代收 2700 分入账，支付转 Settled，骑手分成 200 分实时入账。

## 关键状态变化

| 节点 | hallStatus | deliveryPlan | deliveryStatus | deliveryStaffId | 支付状态 |
| --- | --- | --- | --- | --- | --- |
| 下单完成 | pending_merchant | merchant | — | — | Authorized |
| 商户接单 | cooking | merchant | — | — | Authorized |
| 无法自送 → 转邻达帮 | cooking | owned | — | — | Authorized |
| 出餐（进自营池） | owned_pool | owned | — | — | Authorized |
| 骑手接自营单 | owned_dispatched | owned | assigned | 7 | Authorized |
| 第一段取货 | owned_dispatched | owned | in_progress | 7 | Authorized |
| 送达交接点 → 入厅 | open | owned | 已清空 | 已清空 | Authorized |
| 第二段抢单 | grabbed | owned | assigned | 7 | Authorized |
| 交接码起送 | grabbed | owned | in_progress | 7 | Authorized |
| 送达完成 | delivered | owned | delivered | 7 | Settled |

注：最终库内字段 handoverMode=to_campus_rider、fulfillmentRoute=R1、handoverCode=1164，与上表一致。

## 关键校验点

- **入厅快照完整性**：下单即写入 fulfillmentRoute / hallStatus / deliveryPlan / handoverMode，流程中未被整份 customFields 回写覆盖（此前 onebridge 覆盖问题已修复）。
- **两段归属隔离**：第一段自营骑手送达交接点后，订单以 open 状态进入接力大厅，原骑手任务结清；第二段抢单后重新签发交接码。
- **交接码强校验**：第二段 campusStartTask 必须携带正确交接码（1164）才能起送。
- **COD 闭环**：送达时登记现金收款 2700 分，支付状态转为 Settled，并同步生成代收凭证与骑手分成 200 分。
- **顾客可见性**：顾客端完整展示五段进度与交接码，与后端状态一致。

## 截图索引 · 商户端：从待接单到自营池

![01 商户待接单](r1-relay-1124b/01-merchant-pending.png)

**01 商户待接单**：R1 订单进入待接单队列，含金额、楼栋与配送方式。

![02 接单后备餐中](r1-relay-1124b/02-merchant-cooking.png)

**02 接单后备餐中**：订单进入备餐中，可选择出餐、无法自送或拒单。

![03 无法自送二次确认](r1-relay-1124b/03-merchant-request-owned.png)

**03 无法自送 · 二次确认**：提示该单将转邻达帮配送，确认后 deliveryPlan=owned。

![04 出餐进入待自营接单](r1-relay-1124b/04-merchant-owned-pool.png)

**04 出餐进入待自营接单**：订单从备餐中移入自营任务池，等待邻达帮骑手接单。

## 截图索引 · 骑手端：第一段自营配送

![05 自营任务池](r1-relay-1124b/05-rider-owned-pool.png)

**05 自营任务池**：骑手切换「接单中」后，任务池出现本单（¥27、A 区 1 号楼）。

![06 已接自营单](r1-relay-1124b/06-rider-owned-task.png)

**06 已接自营单**：状态为待取货，展示「我已到店 · 开始取货」。

![07 第一段已取货](r1-relay-1124b/07-rider-owned-picked.png)

**07 第一段已取货**：配送中，前往南门交接点，可拍照存证送达。

![08 送达交接点入厅待抢](r1-relay-1124b/08-rider-hall-second.png)

**08 送达交接点 · 入厅待抢**：第一段结束，订单以接力单形式出现在大厅。

## 截图索引 · 第二段：拾光传信者接力

![09 第二段抢单成功](r1-relay-1124b/09-rider-second-task.png)

**09 第二段抢单成功**：订单标记「接力单」，需刷新或输入交接码后起送。

![10 交接码输入弹层](r1-relay-1124b/10-rider-handover-code.png)

**10 交接码输入弹层**：起送前强制输入 4 位交接码，校验不通过不可起送。

![11 第二段配送中](r1-relay-1124b/11-rider-second-picked.png)

**11 第二段配送中**：交接码校验通过，前往 A 区 1 号楼送达。

![12 骑手分成入账](r1-relay-1124b/12-rider-earning.png)

**12 骑手分成入账**：订单 #232 送达后 +¥2.00，实时记入拾光传信者钱包。

## 截图索引 · 完成回执：商户与顾客

![13 商户今日完成](r1-relay-1124b/13-merchant-completed.png)

**13 商户今日完成**：本单进入已完成列表（¥27 · 已送达 · 可退款），今日完成单量与金额同步更新。

![14 顾客订单跟踪](r1-relay-1124b/14-customer-delivered.png)

**14 顾客订单跟踪**：五段进度完整：商家接单 → 自营接单 → 送达交接点 → 接力取货 → 配送上楼 → 已送达；可见交接码 1164 与实付 ¥27。

## P0 复测：分段导航与交接点展示（2026-11-24）

### 复测背景与本次改动

上一轮实测暴露两个骑手端卡点：导航目的地不区分接力段位（第一段就可能直接导航到楼栋）、任务卡与大厅卡看不到交接点。本轮已完成 P0 修复并在生产验证：

| 改动点 | 修复前 | 修复后 |
| --- | --- | --- |
| 导航目的地 | 不区分段位，可能跨段导航 | 按段位切换：第一段 店铺 → 交接点；第二段 交接点 → 楼栋 |
| 导航按钮文案 | 统一「导航」 | 取货阶段「导航去取货」、送达阶段「导航去送达」；缺交接点坐标时明确提示 |
| 任务卡（在途页） | 无交接点 | 显示「交接点：南门交接点」 |
| 大厅卡 / 自营池卡 | 无交接点 | 显示「交接点：南门交接点」 |
| 大厅接口 | `CampusHallOrderCustomFields` 缺交接点字段，前端查询报 400 | 新增 `handoverPointName` / `handoverPointAddress`，大厅与自营池恢复正常 |
| 接力段位判定 | 仅靠 `handoverAt` 推断，历史单缺字段会被当成第一段导回店铺 | 后端显式返回 `leg`（1/2），并以 `hallStatus=grabbed/delivered` 兜底 |
| 组卡导航 | 仅能逐单展开导航，已送达子单仍显示导航按钮 | 组卡头部新增整组导航（未取货优先），子单仍可逐单导航；已送达子单不再显示导航按钮 |
| 全程路线 | 只能逐段导航，看不到完整取送路线 | 新增「🗺️ 全程导航」，一次规划「当前位置 → 取货点 → 送达点」 |
| 店铺名 | 取自渠道 code，显示为 `t21` | 留空由前端回退为「取货点」，不再显示渠道 code |

### 复测订单结果

复测使用与上一轮相同的账号与环境，新造订单并完整跑通两段接力。

| 项目 | 内容 |
| --- | --- |
| 订单号 / ID | 5G3PNAU248PS97GE / 235 |
| 订单状态 | Delivered（已送达） |
| 配送路线 | R1 · 交接点：南门交接点 |
| 收货信息 | A 区 1 号楼 |
| 金额 | ¥25.00 商品 + ¥2.00 运费 = ¥27.00（COD） |
| 交接码 | 1062 |
| 骑手分成 | ¥2.00（200 分） |
| COD 台账 | 2700 分 · confirmed（骑手送达确认实收） |

同批复测中间单 233（BZHZ84W3AEGE7AGQ，交接码 2695）与 234（TC9L9EKFN5C6CZCZ，交接码 3546）同样为 Delivered，COD 各 2700 分，用于验证修复前后的大厅查询与状态推进。

### 复测流程节点（订单 235）

1. **22:25:11 · 顾客下单并完成 COD 支付登记**：R1 + A 区 1 号楼，进入 pending_merchant。
2. **22:25:14 前后 · 商户接单 → 无法自送转邻达帮 → 出餐**：deliveryPlan=owned，订单进入自营任务池（owned_pool）。
3. **22:25:39 · 邻达帮骑手接自营单并取货**：第一段出发，导航目标为商户店铺（按钮「导航去取货」）。
4. **22:25:43 · 送达南门交接点并入厅**：hallStatus=open，第一段任务结清，导航目标切换为交接点（按钮「导航去送达」）。
5. **22:25:49 · 拾光传信者抢第二段单**：重新签发交接码 1062，导航目标为交接点（按钮「导航去取货」）。
6. **22:25:58 · 校验交接码起送并送达 1 号楼**：导航目标切换为楼栋（按钮「导航去送达」）；拍照送达后记 COD 实收 2700 分、骑手分成 200 分，订单转 Delivered。

### 关键状态变化（订单 235）

| 节点 | hallStatus | deliveryPlan | deliveryStatus | 导航目标 / 按钮 |
| --- | --- | --- | --- | --- |
| 出餐进自营池 | owned_pool | owned | — | — |
| 骑手接自营单 | owned_dispatched | owned | assigned | 店铺 / 导航去取货 |
| 第一段取货 | owned_dispatched | owned | in_progress | 交接点 / 导航去送达 |
| 送达交接点入厅 | open | owned | 已清空 | — |
| 第二段抢单 | grabbed | owned | assigned | 交接点 / 导航去取货 |
| 交接码起送 | grabbed | owned | in_progress | 楼栋 / 导航去送达 |
| 送达完成 | delivered | owned | delivered | — |

### 复测截图

![01 自营任务池显示交接点](retest-1124/01-owned-pool.png)

**01 自营任务池**：任务卡直接显示「交接点：南门交接点」，并标注「自营接力（送到校园交接点）」。

![02 第一段待取货](retest-1124/02-leg1-assigned.png)

**02 第一段待取货**：未取货时导航按钮为「导航去取货」，目标为商户店铺；卡片同时展示交接点。

![03 第一段配送中](retest-1124/03-leg1-inprogress.png)

**03 第一段配送中**：取货后按钮变为「导航去送达」，目标切换为交接点；主操作是「送达校园交接点」。

![04 大厅接力单显示交接点](retest-1124/04-hall-relay.png)

**04 大厅接力单**：第一段入厅后，大厅卡显示「交接点：南门交接点」与「接力单（到校门口交接点取货）」，可直接一键接单。

![05 第二段待取货](retest-1124/05-leg2-assigned.png)

**05 第二段待取货**：抢单后进入待取货，导航按钮「导航去取货」的目标是交接点，并展示「刷新交接码」。

![06 第二段配送中](retest-1124/06-leg2-inprogress.png)

**06 第二段配送中**：交接码 1062 校验通过后，导航按钮「导航去送达」的目标切换为 A 区 1 号楼，可「我已送达（拍照存证）」。

![07 顾客端订单已送达](retest-1124/07-customer-orders.png)

**07 顾客端订单列表**：订单 5G3PNAU248PS97GE 显示「已送达」，实付 ¥27.00。

### 复测结论

分段导航、按钮文案与交接点展示均按预期生效；大厅/自营池接口补字段后不再报 400。两段接力在同一个骑手账号下也能完整闭环，交接码校验与 COD 收款链路保持正常。

## 骑手导航逻辑与边界处理

### 路线规则：单目标 + 状态驱动

导航不会一次性规划「取货点 → 送达点」的完整路径，而是每次只给当前阶段一个目的地，由 `deliveryStatus` 切换：

| 阶段 | 未取货（assigned） | 已取货（in_progress） |
| --- | --- | --- |
| R1/R2 第一段 | 店铺（导航去取货） | 校园交接点（导航去送达） |
| R1/R2 第二段 | 校园交接点（导航去取货） | 收货楼栋（导航去送达） |
| 直达单 | 店铺 | 收货楼栋 |

取货阶段的目标只会是取货点，送达阶段才会切到送达点，因此不存在「先送后取」。

除逐段导航外，在途页新增「🗺️ 全程导航」：未取货时把取货点作为途经点，一次拉起腾讯地图规划「当前位置 → 取货点 → 送达点」，骑手无需分两次点击；取货后则直接规划到送达点。

### 全程导航（腾讯地图 URI）

- 入口：在途页订单操作区「🗺️ 全程导航」，与「导航去取货/去送达」并列；
- 实现：`apis.map.qq.com/uri/v1/routeplan`，`to` 为送达点，未取货时 `via` 为取货点（第一段=店铺，第二段=交接点）；起点不传，使用骑手当前位置；
- Key：构建期 `VITE_QQMAP_KEY` 注入 `window.__uniConfig.qqMapKey`，URI 的 `referer` 复用该 Key；
- 降级：未配置 Key 时提示「未配置地图 Key，无法一键全程导航，请使用分段导航」，逐段导航不受影响。

### 段位判定（leg）

`campusRiderNav` 返回显式段位，前端不再自行猜测：

- `isSecondLeg` = 接力单 且（`handoverAt` 非空 或 `hallStatus ∈ {grabbed, delivered}`）
- `leg` = `isSecondLeg ? 2 : 1`，直达单恒为 1
- 前端以 `leg` 为准；旧后端缺该字段时退回 `isSecondLeg`

好处：历史订单即使缺少 `handoverAt`，只要已进入大厅并被抢单（`hallStatus=grabbed`），仍会按第二段导航到「交接点 → 楼栋」，不会错误地导回店铺。

### 组卡导航

- 组卡头部新增**整组导航**按钮：按组内子单推导目标，存在未取货子单时优先导航去取货，全部取货后再导航去送达；
- 子单展开行仍保留逐单导航，每个子单按自己的交付状态与段位选择目的地，组内状态不同步也不会把整组导错；
- 已送达子单不再展示导航按钮（后端本身也只允许 `assigned / in_progress` 查询导航）。

### 兜底与已知限制

- 接力单缺少交接点坐标时提示「未配置交接点坐标」，不发起导航，避免导到错误地址；
- 未接单或已送达时后端拒绝导航查询（仅本单骑手且 `assigned / in_progress` 可查）；
- 店铺坐标优先取下单快照的店铺坐标（订单 `customFields.storeLat / storeLng`），历史单或未快照单回退渠道级 `campus_fulfillment_config.storeLat / storeLng`；
- 全程导航依赖腾讯地图 URI 的 Key 域名白名单；若 Key 未开通 URI 能力，腾讯地图页面可能提示校验失败，此时使用逐段导航即可；
- 店铺名不再取渠道 code（会显示成 `t21`），下单时快照店铺名称，未快照的历史单由前端回退为「取货点」。

### 多商户店铺坐标（p48）

- 新增 `campus_merchant_store` 表：同一渠道可维护多个商户取货点（名称、地址、电话、经纬度、默认/启停），后台「校园配置 → 取货店铺坐标（多商户）」维护，渠道内最多一个默认店铺；
- 商品在「商品管理 → 取货店铺」归属店铺（`Product.customFields.campusStoreId`），留空则跟随渠道默认店铺；
- 下单进入支付前按「商品归属店铺 → 渠道默认店铺 → 渠道兜底坐标」解析并写入订单快照（`storeId / storeName / storeAddress / storePhone / storeLat / storeLng`）；
- 同一购物车包含多个店铺的商品时直接拦截，提示「购物车包含多个店铺的商品，请分店铺下单」，避免一单出现多个取货点；
- 运营后续修改店铺坐标不影响已下单在途单；删除店铺会自动解除商品归属并回退默认店铺，历史订单快照保留。

## 数据清理与可复现性

调试过程中产生的 3 笔中间单（ID 229 / 230 / 231）已连同支付、履约、库存流水、代收凭证、分成与超时任务一并删除，生产库保留首轮正式测试单 KHPK2YHRV6G8GEWR（232）与二次复测单 233 / 234 / 235。

清理采用事务执行，匹配条件限定为指定订单 ID 与其履约、支付关联行，执行后复核 order / payment / rider_earning / campus_cod_receipt 均无残留。

## 附录：关键接口与字段

| 端 | 接口 | 作用 |
| --- | --- | --- |
| shop | campusSetDeliveryTarget | 写 R1 路线与楼栋，生成入厅快照 |
| admin | campusMerchantAcceptOrder / campusMerchantRequestOwned / campusMerchantCookingDone | 接单、转邻达帮、出餐 |
| shop | campusOwnedPoolAll / campusRiderAcceptOwned | 自营任务池、接自营单 |
| shop | campusStartTask / campusRiderOwnedArrived | 第一段取货、送达交接点入厅 |
| shop | campusGrabOrder / campusTaskHandoverCode | 第二段抢单、获取交接码 |
| shop | campusStartTask(code) / campusDeliverTask | 校验交接码起送、拍照送达并登记 COD 收款 |

数据来源：生产库 da（PostgreSQL）order / payment / rider_earning / campus_cod_receipt 直接查询核对；Vendure GraphQL admin-api 与 shop-api 状态查询；截图取自 www.lindabang.cn 商户后台与 H5 骑手、顾客端实拍，时间 2026-11-24 19:13–19:15。
