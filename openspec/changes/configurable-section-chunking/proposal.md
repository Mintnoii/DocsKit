# Proposal: 章节切分策略化与底层算子统一 (Configurable Section Chunking)

- **Change ID**: `configurable-section-chunking`
- **Status**: completed
- **Created**: 2026-11-13
- **Authors**: Technical Lead / Architect

---

## 1. 契约背景与设计动机

2026-11-08 的两份提案让同源的 TeamWiki 章节切分实现分叉。Ghost 在 `adopt-teamwiki-compile-and-sense-patterns/tasks.md` 第 117 行要求移植为「Ghost 自有纯 TS」，第 94 行立零依赖铁律，产出不得引用源仓库；DocsKit 在 `init-cyberbrain-engine/proposal.md` 把同一份实现的 AST 升级版下沉为 `docskit/patch`。隔一天零依赖约束的前提失效，此后无人重评，于是三个 `parseSections` / `diffDocumentSections` / `applySectionPatch` 同名函数在两仓各有一份，签名与语义全不同。

GN 双轨调研证实两类知识库的分歧集中在编译业务语义层。个人库一页一概念、跨源融合、认知更替块累积、未改章节逐字节保真；团队库一份权威文档按标题树切片、版本迭代、接口废弃声明、责任链与证据锚点。底层切分规则另当别论，标题层级、引言命名、代码块免疫、是否保留原始切片这几项属于纯语法能力，参数化后两侧可以共用一份实现。

本提案把底层算子收回 DocsKit，业务语义留在各项目组合。它跟「两份实现合理分叉」的判定并不冲突，那份判定针对业务语义层。

### 素材源流

- `Ghost/_raw/调研报告/个人知识库与团队知识库文档切分方案差异调研.md`，含 GN 双轨证据、八处结构性分歧、`SectionPolicy` 契约草案与兼容性影响面清单
- Ghost 提交 `c1729c80` 留档该报告
- TeamWiki 提交 `b1b81f0` 修复章节对账丢失修订号与中文文案注入，附行为实证
- G 轨回读卡片：`wiki/learning/LLM-Wiki 编译式知识库范式.md`、`LLM 知识库增量编译演化机制.md`、`策略模式.md`
- N 轨 36 条一手信源，索引见调研报告末节

## 2. 目标与非目标

目标：

1. `SectionPolicy` 能力轴参数化，字段硬上限 5，只承载纯语法规则；
2. `./presets` 提供两个按能力语义命名的 preset，默认值与 DocsKit 现行行为逐字等价；
3. Ghost 逻辑章节切分消费 `docskit/patch` 的 AST 版并传入 `ATOMIC_CARD_SECTIONS`，消除同名异义；字节保真所需的 `parseInternalSections` 状态机保留在本地；
4. TeamWiki 把 `VERSIONED_DOC_SECTIONS` 接入编译层并收成一处契约，锁死产物不变；
5. Ghost 补上 `_raw/` 合规入库通道，解除只读守卫对宪法 §3.8 授权动作的误伤。

非目标：

- 不合并两侧编译业务语义，认知更替块累积、接口废弃判定、责任链与证据锚点、累积型元数据继续留各项目；
- 不迁移 Ghost 的概念融合语义，`patchConceptSections` 与 `splitCurrentBody` 继续承担认知更替块累积与连续多轮不嵌套；
- 不改 `applySectionPatch` 的公开签名；
- 不引入第三种 preset，也不把预设做成封闭枚举；
- 不在引擎内出现 `PKM`、`TeamWiki`、`Ghost` 等项目字面量。

## 3. 影响面

| 仓库 | 改动 | 兼容策略 |
| --- | --- | --- |
| DocsKit | `section-patcher.ts` 两个函数加可选 policy 参数，新增契约与两个 preset | 默认 `VERSIONED_DOC_SECTIONS` 与现行行为等价，runner 与现有调用零改动 |
| Ghost | `section-patcher.ts` 三个函数改 `splitConceptSections` / `diffConceptSections` / `patchConceptSections`，逻辑切分换成 AST 版加 `ATOMIC_CARD_SECTIONS` | 15 条章节对账测试逐条等价，`parseInternalSections` 与 `splitCurrentBody` 留本地保字节保真与幂等 |
| TeamWiki | 新增 `section-contract.ts` 收拢策略并暴露两个语义函数，补常驻回归，宪法与架构文档同步 | 默认值等价，产物逐字不变 |
| Ghost 扩展 | 新增专用入库 Tool | 通用守卫保持纯路径委托，不接业务白名单 |

两仓都用 `link:../DocsKit`，公开 API 变更会立刻波及双方。可选参数加默认值兜底，避免 breaking change。

## 4. 验收门禁

- DocsKit：`pnpm typecheck`、`pnpm test`、`pnpm build`
- Ghost：`pnpm typecheck`、`pnpm test`、`pnpm wiki:lint`，14 条章节对账测试逐条等价，重点复跑 builder-reconcile 的 Frontmatter 隔离回归
- TeamWiki：15 项 verify 与 lint 全绿（含新增 `verify:section`）
- engine-purity 测试断言引擎内不出现项目名字面量
- 规约结案前不得提交实现代码，tasks 全量勾选回写后再出示提交建议
