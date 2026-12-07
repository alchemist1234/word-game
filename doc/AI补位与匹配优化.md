# AI 补位与匹配优化记录

## 1. 目标

缩短 1v1 / 4 人混战的匹配等待，同时避免玩家通过昵称、入场节奏、段位、行为频率明显识别出 AI。

## 2. 补位时间

每个队列条目入队时写入随机 `aiFillAt`，不再使用固定 30 秒：

| 模式 | 1v1 | 4 人混战 |
|---|---|---|
| 休闲 | 6–9 秒 | 6–8 秒开始补位，每 1.2 秒补 1 人 |
| 段位 | 12–15 秒 | 10–14 秒开始补位 |

- 有真人可配对时优先真人。
- 4 人局按 `4 - 真人数量` 计算补位错峰，客户端队列显示 `已就绪 X/4`。
- 段位赛 AI 使用其展示段位参与结算，避免高段位玩家刷 1 段 AI。

## 3. AI 身份隐藏

- 昵称改为自然昵称池（如“清风渡”“南巷旧人”），不再出现 `AI·`、`机器人`、`陪练`、甲乙丙丁。
- 客户端协议不再下发 `isAi` / `aiLevel`：`match_start`、`match_start_4p`、`match_tick_4p`、`match_end_4p`。
- 4 人局的 AI 展示 ID 映射为正数，避免通过负数识别；数据库与管理端仍保留真实 `isAi`。
- 结果页不再出现 `AI` 兜底文案。

## 4. 拟人行为

- AI 出词间隔最低 2.5 秒；少量概率追加 3–6 秒“思考停顿”。
- 首词延迟 3–7 秒，避免倒计时结束立即出词。
- 4 人局 AI 按基础等级上下浮动一级，强弱和分数轨迹不同。
- 1v1 AI 展示玩家本人段位；4 人局展示房间真人平均段位 ±1。

## 5. 验证

```bash
cd server && npm test && npm run typecheck
cd client && npm test && npm run typecheck && npm run build:h5 && npm run build:mp-weixin
```

重点用例：

- `match.constants.test.ts`：补位时间区间。
- `match.presenter.test.ts`：AI 自然昵称、正数公开 ID。
- `ai.service.test.ts`：出词间隔下限与思考停顿。
- `match.service.test.ts`：胜负判定未受影响。
