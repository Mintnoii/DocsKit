# Design: 章节切分策略化与底层算子统一

- **Change ID**: `configurable-section-chunking`
- **Status**: completed

---

## 1. 分层判据

`SectionPolicy` 只承载纯语法规则。新增字段须先过一道判据：它能否在不了解任何知识库业务的前提下解释清楚。字段硬上限 5，当前草案用 4 个。

留在各项目组合、不进 policy 的内容：历史更替块累积、废弃声明文案、责任链与证据锚点、累积型元数据、`apply` 层重渲染策略。`SectionTexts` 管文案，`SectionPolicy` 管结构，两者物理分开，避免改一处牵动另一处。标题行是否纳入切片由 `SectionBlock` 同时提供 `content` 与 `rawText` 解决，不新增参数。

NILUS 的共享库实证写明「share technical capability sparingly, do not share domain semantics across bounded contexts」，B 层留项目侧正是守这条边界。Ben Morris 的结论是库越 opinionated 越没用，字段上限由此而来。

## 2. 契约

```ts
export interface SectionPolicy {
  /** 作为独立章节边界的标题层级 */
  readonly headingLevels: readonly (2 | 3 | 4)[];
  /** 首个标题前内容的归属方式，leading 为空 heading，named 用 texts.introTitle */
  readonly introNaming: "leading" | "named";
  /** 未改章节的 content 是否取原始切片而不 trim 重渲染 */
  readonly preserveRawText: boolean;
  /** 是否启用反引号 API 签名消失检测 */
  readonly detectRemovedApis: boolean;
}
```

契约放 `src/contracts/`，跟 `SectionTexts` 分文件，避免文案与结构缠绕。

## 3. 预设

两个常量放 `src/presets/section-policies.ts`，`package.json` 的 `./presets` 子路径已存在，无需新增 exports。

```ts
export const VERSIONED_DOC_SECTIONS: SectionPolicy = Object.freeze({
  headingLevels: [2, 3],
  introNaming: "named",
  preserveRawText: false,
  detectRemovedApis: true,
});

export const ATOMIC_CARD_SECTIONS: SectionPolicy = Object.freeze({
  headingLevels: [2],
  introNaming: "leading",
  preserveRawText: true,
  detectRemovedApis: false,
});
```

`VERSIONED_DOC_SECTIONS` 与 `parseSections` 现行的 H2/H3 过滤、`diffDocumentSections` 现行的 `API_PATTERN` 检测、`applySectionPatch` 现行的重渲染行为逐字等价，作为所有算子的默认参数，保证 runner 与 TeamWiki 现有调用零改动。`ATOMIC_CARD_SECTIONS` 供 Ghost 显式传入。

## 4. API 签名

```ts
parseSections(markdown, texts = NEUTRAL_TEXTS, policy = VERSIONED_DOC_SECTIONS): SectionBlock[]
diffDocumentSections(oldMarkdown, newMarkdown, docTitle = "", texts = NEUTRAL_TEXTS, policy = VERSIONED_DOC_SECTIONS): SectionDiffResult
applySectionPatch(oldCardRaw, diffResult, options: ApplyPatchOptions = {}): string  // 保持不变
```

`parseSections` 里 `.filter((heading) => heading.depth === 2 || heading.depth === 3)` 改为 `policy.headingLevels.some((level) => level === heading.depth)`。用 `some` 而非 `includes`，让 `heading.depth` 的 `number` 类型与字面量联合类型安全对齐，避免落地时靠 `as` 抹平。intro 命名与 `API_PATTERN` 检测都改为读 policy 字段。

`preserveRawText` 只影响 `SectionBlock.content` 的取值。`applySectionPatch` 签名不动，Ghost 的 `apply` 层继续留本地消费 `rawText`，因此不必给通用算子加重渲染开关。

## 5. 命名与实现约束

preset 按能力语义命名，引擎里不得出现 `PKM`、`TeamWiki`、`Ghost` 等项目字面量，engine-purity 测试加对应断言。算子只读 policy 字段，禁止写成 `if (strategy === "xxx")` 分支，`策略模式` 卡片给的反例正是单一函数里用大篇幅 if-else 穷举分支。两种 preset 是起点，允许调用方展开覆盖任意字段（`{ ...ATOMIC_CARD_SECTIONS, headingLevels: [2, 3] }`），第三个知识库进来时加组合即可，不必改引擎。

## 6. 分仓改动点

| 仓库 | 文件 | 动作 |
| --- | --- | --- |
| DocsKit | `src/contracts/section-policy.ts` | 新增四字段契约 |
| DocsKit | `src/presets/section-policies.ts`、`src/presets/index.ts` | 新增两个 preset 并导出 |
| DocsKit | `src/layers/compile/patch/section-patcher.ts` | 两个函数加可选 policy 参数，三处硬编码改读字段 |
| DocsKit | `tests/refactor-regression.test.ts`、`tests/engine-purity.test.ts` | 补参数矩阵与项目名字面量断言 |
| Ghost | `.pi/lib/compile/section-patcher.ts`、`builder.ts` | 行切分状态机换成 AST 版，三个同名函数改私有语义名 |
| Ghost | `.pi/extensions/ghost-ingest/` | 新增专用入库 Tool，校验 `entry` 与文件是否已存在 |
| Ghost | `AGENTS.md` §2.2 | 补章节对账场景条款，仿 Late Chunking 判例 |
| TeamWiki | `src/compile/section-contract.ts`、`src/compile/pipeline.ts`、`tests/verify-section-contract.ts`、`AGENTS.md` §3.1、`docs/DESIGN-MATRIX.md` | 策略与文案收成一处契约并暴露两个语义函数，编译层不再散落传参，补常驻回归；行为不变，产物与默认值逐字等价 |

## 7. 风险与缓解

- 两仓 `link:../DocsKit` 让公开 API 变更立刻波及双方。可选参数加默认值兜底，避免 breaking change。
- `SectionTexts` 与 `SectionPolicy` 缠绕会让 preset 同时背负文案与结构。契约层物理分开，preset 文件也分开。
- 参数矩阵膨胀会把通用库变成侵入式库。字段硬上限 5，新增字段须过「纯语法规则」判据。
- 把 `applySectionPatch` 一并迁到 DocsKit 会让 Ghost 丢逐字节等价。本设计明确只迁前半段。
- 引擎持有项目名会让第三个知识库进来时逼出 `STRATEGY_3`。命名约束由 engine-purity 测试兜底。
- 只给 `applySectionPatch` 注入 texts 而 `diffDocumentSections` 保持默认，会让两侧章节集合对不上。TeamWiki 提交 `b1b81f0` 已按两处同传修好，改造后验收须复跑该用例。

## 8. 收益边界

此方案消除两份手搓 fence 状态机约 150 行、三个同名异义函数，以及新增知识库时复制解析器的成本，顺带让 Ghost 拿到 AST 免疫代码块伪标题的正确性。调研报告里八处结构性分歧一条都不会消失，它们属于业务层，本就不该被消除。

## 9. 实现决策记录

P0、P1、P2、P3 于 2026-11-13 全部落地，实现与本设计草案有多处收敛，记录如下。

**契约分层守引擎纯度**：`SectionPolicy` 接口与 `DEFAULT_SECTION_POLICY` 放 `src/contracts/section-policy.ts`，`parseSections` 与 `diffDocumentSections` 的默认参数引用它。引擎层不 import `src/presets/`，避免通用算子反向依赖业务预设层。`src/presets/section-policies.ts` 的 `VERSIONED_DOC_SECTIONS` 是 `DEFAULT_SECTION_POLICY` 的别名，源码层零重复定义；`ATOMIC_CARD_SECTIONS` 在该文件定义。

**`ApplyPatchOptions` 加 `policy?`**：`applySectionPatch` 的函数签名保持三参数不变，第三参 options 新增可选 `policy`。内部 `parseSections(oldCardRaw, texts, policy)` 必须与 `diffDocumentSections` 同 policy，否则 intro 命名不一致会让 patches 匹配不上。调用方须两处同传，TeamWiki 提交 `b1b81f0` 已按此约束处理 texts。

**`leading` 模式的 intro 识别**：`isIntro` 改为按 policy 分流，`named` 沿用 `texts.introKeywords`，`leading` 按空标题 `title === ""` 识别。Ghost 迁移后能拿到 `heading: ""` 的导言块，且它退出章节对账。

**`detectRemovedApis` 的作用域**：只控制 `changed` 分支里反引号签名消失的判定。关闭时签名消失归 `UPDATED`，章节整体消失仍归 `DEPRECATED`，两者语义不同。

**`preserveRawText` 的边界**：`parseMarkdownSafely` 在源头已 trim 掉 body 尾部空白，`preserveRawText` 只能保证不额外 trim 章节切片，无法恢复文档尾部空白。实测 `## 章节` 后带首尾空白的正文在该开关下得到 `\n\n  内容带空白`。Ghost 若要严格逐字节保真，仍须靠本地 `apply` 层，这印证了第 8 节只迁前半段的判定。

**跨子路径引用边界**：`tsup.config.ts` 的 `splitting: false` 让 `docskit/patch` 与 `docskit/presets` 各自内联契约模块。源码层 `VERSIONED_DOC_SECTIONS === DEFAULT_SECTION_POLICY` 成立，跨 dist 子路径导入时两个常量值等价但 `===` 不成立。下游实证已确认默认与显式预设的产物逐字相等。消费方按值比较策略，禁止用引用相等判断；改动打包配置风险大于收益，本轮不动。

**消费方显式声明策略**：DocsKit `AGENTS.md` 新增第 10 条铁律，要求项目侧按知识库形态显式传入策略，禁止靠隐式默认值锁定行为。DocsKit 侧同步四份项目文档：`AGENTS.md`、`README.md`、`docs/CAPABILITIES.md`、`docs/BUILDING-VAULTS.md`，能力表补 `SectionPolicy` 与两套预设，配方补显式传参示例。TeamWiki 新增 `src/compile/section-contract.ts` 收拢策略与文案，暴露 `diffTeamWikiSections` 与 `patchTeamWikiSections` 两个语义函数，`pipeline.ts` 不再散落传参；`tests/verify-section-contract.ts` 挂 `pnpm verify:section` 常驻回归，`AGENTS.md` §3.1 与 `docs/DESIGN-MATRIX.md` 同步写明契约。行为实证确认显式与隐式产物逐字相同，改动只锁意图不改行为。

**P0 合规入库通道**：Ghost `.pi/lib/ingest/manual-intake.ts` 提供三组 `entry` 与物理目录的固定映射，用 picomatch 声明式白名单、路径越界断言、`wx` 排他新建与 Frontmatter 自行生成；`ghost-ingest` 注册 `ghost_intake` Tool 并按 Pi 官方要求用 `withFileMutationQueue` 包裹写盘。通用守卫 `evaluateToolCallPathGuard` 保持纯路径委托，只拦内置 `write` / `edit`，自定义 Tool 放行，判定由 `.pi/tests/manual-intake.test.ts` 常驻锁定。Ghost 宪法 §3.8 补统一通道条款，历史底座零改动。守卫生效面不改，业务语义没有渗入通用算子。

**P2 Ghost 迁移的边界**：`.pi/lib/compile/section-patcher.ts` 只用 `docskit/patch` 的 `parseSections` 替换逻辑切分，显式传 `ATOMIC_CARD_SECTIONS` 与 `ZH_CN_SECTION_TEXTS`，输出适配成 Ghost 的 `MarkdownSection`。`parseInternalSections` 的行状态机保留，它产出的 `rawSlice` 含标题行与原始空行结构，DocsKit 的 `SectionBlock.rawText` 只覆盖标题之后的内容，两者不可互换；`splitCurrentBody` 与 `formatDeprecationNotice` 继续留本地，承担认知更替块连续多轮不嵌套。三个函数改用 `splitConceptSections` / `diffConceptSections` / `patchConceptSections` 语义名，跨项目同名异义消除。15 条章节对账用例与 10 条 Frontmatter 隔离回归逐条通过，产物与改造前等价。

**策略不扩散到证据锚点与检索切块**：GN 复核后维持边界。`SectionPolicy` 只作用于 `parseSections` / `diffDocumentSections` / `applySectionPatch` 三个编译期章节对账函数。TeamWiki `anchors.ts` 的 `标题路径#pN` 加 8 位指纹由 `verify-evidence-anchors` 用例 5 锁死稳定性，`source_ref` 存在卡片 frontmatter 并由 `wiki:lint` 复算，要求坐标与配置无关；`searcher.ts` 的 Late Chunking 由 `POLICY.sense.maxTokens` 编码窗口与 AST 跨度决定。两处引入可变策略都会破坏既有契约，且锚点只认 H2/H3 会让三级标题路径塌成父章节、段落序号重排。Ghost 宪法 §2.2 已有 `locateTopSectionsWithLateChunking` 专供长文档的同构判例。TeamWiki `AGENTS.md` §3.1 已写明该边界，本提案不实施扩散。重新评估的判据是「同一份底座要按不同知识库形态产出不同锚点集」成为真实需求，届时须先做全库 `source_ref` 重算与审计链回溯。

**`runPipeline` 的策略边界**：`src/layers/compile/pipeline/runner.ts` 内部仍走默认策略，`PipelineOptions` 尚无 policy 字段。通用流水线不预设知识库形态，把策略接进流水线属于后续提案，本轮不动；`docs/BUILDING-VAULTS.md` 已如实标注该边界。

## 10. 验证命令

```text
(cd DocsKit && pnpm typecheck && pnpm test && pnpm build)
(cd Ghost && pnpm typecheck && pnpm test && pnpm wiki:lint)
(cd TeamWiki && pnpm exec tsc --noEmit && pnpm lint)
```
