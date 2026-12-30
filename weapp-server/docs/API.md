# 智体私教后端 API 文档

## 基础约定

- 基础地址：模拟器 `http://127.0.0.1:3000`；手机真机调试改为电脑局域网 IP。
- 除 `/api/health`、`/api/avatar/:text`、`/api/login` 外，所有接口需在请求头携带 `X-Token`。
- 写操作（`POST`/`PUT`/`DELETE`）建议携带 `Idempotency-Key`（8-128 位字母数字下划线），相同键重复提交直接返回首次结果，防止网络重试导致重复下单/预约。
- 响应统一结构：`{ code, message, data, requestId }`，列表接口额外响应头 `X-Total-Count`。
- 金额统一以「分」为内部记账单位，同时给前端返回 `price`（元）与 `price_cents`（分），杜绝浮点误差。

### 错误码

| HTTP | code | 含义 |
|---|---|---|
| 200 | 0 | 成功 |
| 400 | 10001 | 参数校验失败 |
| 401 | 10002 | 未登录或登录过期 |
| 403 | 10003 | 权限不足（需管理员） |
| 404 | 10004 | 资源不存在 |
| 409 | 10009 | 状态冲突（名额已满/重复预约/状态不允许） |
| 429 | 10010 | 触发限流 |
| 409 | 10011 | 幂等键冲突 |
| 402 | 10012 | 余额不足 |
| 500 | 10500 | 服务内部错误 |

## 认证与用户

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查、模式、迁移版本 |
| POST | `/api/login` | 传 `code`（配置 AppSecret 时）或空体（开发模式），返回 `token`、`role`、`shortId` |
| POST | `/api/logout` | 注销当前会话 |
| GET | `/api/user/profile` | 个人资料、余额、预约数、未读消息数 |
| PUT | `/api/user/profile` | 更新 `nickname`、`phone`、`gender`、`avatarUrl` |
| GET | `/api/user/sessions` | 登录设备/会话列表 |

## 目录与训练计划

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/coaches` | 教练列表，支持 `category`、`keyword`、`page`、`pageSize` |
| GET | `/api/therapists` | 康复师列表，支持 `keyword`、分页 |
| GET | `/api/products` | 商品列表，支持 `category`、`keyword`、分页 |
| GET | `/api/videos` | 课程列表，含当前用户播放进度，支持 `category` |
| GET | `/api/videos/:id` | 课程详情（自动累加浏览量） |
| GET | `/api/plan` | 今日训练计划与完成分钟数 |
| GET | `/api/avatar/:text` | 本地 SVG 头像（已做 XML 转义） |

## 排班与预约

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/schedules` | 排班查询，支持 `providerType=coach\|therapist`、`providerId`、`date` |
| POST | `/api/bookings` | 创建预约：`serviceType`、`providerId`、`schedule_id`（或 `start_time`）、`remark`；事务扣名额 + 防重复 |
| GET | `/api/my-bookings` | 我的预约，支持 `status` 筛选 |
| POST | `/api/bookings/:id/cancel` | 取消预约并释放名额；距开始不足 `FREE_CANCEL_HOURS` 扣 20% 违约金 |
| POST | `/api/bookings/:id/review` | 已完成预约评价：`rating`(1-5)、`content` |
| GET | `/api/bookings/reviews` | 服务者评价列表：`providerType`、`providerId` |

## 购物车、订单与钱包

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/api/cart` | 查看/加入购物车（`productId`、`quantity`） |
| PUT/DELETE | `/api/cart/:id` | 修改数量/勾选、移除 |
| GET | `/api/orders` | 我的订单，支持 `status` |
| GET | `/api/orders/:id` | 订单详情（含商品明细） |
| POST | `/api/orders` | 下单：`items` 数组或 `productId+quantity` 或 `fromCart:true`，支持 `addressId`；事务扣库存并写库存流水 |
| POST | `/api/orders/:id/pay` | 支付：`method=balance\|mock_wechat` |
| POST | `/api/orders/:id/cancel` | 取消待支付订单或已付款退款，回滚库存与余额 |
| POST | `/api/orders/:id/confirm` | 确认收货 |
| GET | `/api/wallet` | 余额、收支统计与流水，支持分页 |
| POST | `/api/wallet/recharge` | 模拟充值：`amountCents`（最低 100 分） |

订单状态机：`待支付 → 已支付 → 待发货 → 已完成`，旁路 `已取消` / `已退款`。

## 用户扩展

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/api/addresses` | 收货地址列表/新增（首个自动默认） |
| PUT/DELETE | `/api/addresses/:id` | 修改/删除地址 |
| GET/POST | `/api/favorites` | 收藏列表/切换收藏：`targetType=coach\|therapist\|product\|video`、`targetId` |
| GET | `/api/notifications` | 消息通知与未读数，支持 `unreadOnly` |
| POST | `/api/notifications/:id/read` | 标记已读（`:id` 可为 `all`） |
| POST | `/api/feedback` | 提交反馈 |
| GET | `/api/feedback/mine` | 我的反馈与回复 |

## 媒体、课程进度与 AI

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/upload` | base64 上传（含文件魔数校验，≤12MB），返回 `/media/xxx` |
| GET | `/media/:file` | 静态媒体服务，支持 `Range` 断点续播 |
| POST | `/api/videos/:id/source` | **管理员**绑定课程视频源 |
| GET/POST | `/api/videos/:id/progress` | 读取/上报播放进度 |
| GET | `/api/video-progress` | 我的全部播放进度 |
| GET | `/api/ai/actions` | 动作库 |
| POST/GET | `/api/ai/sessions` | 提交/查询训练记录 |
| GET | `/api/ai/stats` | 训练统计、平均分、按动作与近 7 日趋势 |

## 管理后台（全部要求 `role=admin`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/dashboard` | 运营看板（用户/预约/GMV/待处理反馈/低库存/近 7 日营收） |
| GET | `/api/admin/{coaches,therapists,products,videos,bookings,orders,feedback,users,audit-logs,inventory-logs}` | 各类管理列表 |
| POST | `/api/admin/{coaches,therapists,products,videos}` | 新增基础资料 |
| PUT | `/api/admin/{coaches,therapists,products,videos}/:id` | 更新基础资料 |
| POST | `/api/admin/{coaches,therapists,products,videos}/:id/toggle` | 上下架 |
| POST | `/api/admin/orders/:id/ship` | 发货 |
| POST | `/api/admin/bookings/:id/complete` | 标记训练完成 |
| POST | `/api/admin/feedback/:id/reply` | 回复反馈并通知用户 |

## 安全机制

1. **认证**：`wx.login` → 服务端 `code2Session`（或开发身份）→ 32 字节随机 token，30 天有效，前端不传 openid。
2. **RBAC**：管理员由 `.env` 的 `ADMIN_OPENIDS` 白名单决定，管理接口与课程视频源修改强制校验。
3. **事务与并发**：`BEGIN IMMEDIATE` + 条件更新 + 数据库部分唯一索引，防止名额超卖与重复预约。
4. **幂等**：`Idempotency-Key` 记录响应并防并发重放。
5. **限流**：按 IP 滑动窗口分别限制读/写/登录频率。
6. **输入与文件安全**：参数范围校验、上传魔数校验、SVG XML 转义、媒体路径白名单、`nosniff` 等安全响应头。
7. **审计与日志**：结构化 JSON 日志按天落盘，关键操作写入 `audit_logs` 表，所有响应带 `X-Request-Id` 便于追踪。
8. **迁移与备份**：`schema_migrations` 版本化迁移；`npm run backup` 使用 `VACUUM INTO` 热备份并保留最近 10 份。
