# Tasks: 章节切分策略化与底层算子统一

- **Change ID**: `configurable-section-chunking`
- **Status**: completed

---

## P0 Ghost 合规入库通道

- [x] Ghost `.pi/lib/ingest/manual-intake.ts` 提供三组 entry 与目录映射、路径白名单、`wx` 排他新建与 Frontmatter 自生成；`ghost-ingest` 注册 `ghost_intake` 并用 `withFileMutationQueue` 包裹写盘 <!-- id: 0 -->
- [x] Ghost `.pi/lib/core/guard.ts` 保持纯路径委托，通用守卫只拦内置 write/edit，自定义 Tool 放行，常驻用例锁定 <!-- id: 1 -->
- [x] 临时 vault 验证 `entry: manual-research` 新建成功且已有素材拒绝覆盖，Ghost 宪法 §3.8 补统一通道条款，历史底座素材零改动 <!-- id: 2 -->

## P1 DocsKit 契约与预设

- [x] `src/contracts/section-policy.ts` 新增四字段契约与默认实例，字段上限写进 design <!-- id: 3 -->
- [x] `src/presets/section-policies.ts` 提供 `VERSIONED_DOC_SECTIONS` 与 `ATOMIC_CARD_SECTIONS` <!-- id: 4 -->
- [x] `parseSections` 与 `diffDocumentSections` 加可选 policy 参数，默认 `DEFAULT_SECTION_POLICY` <!-- id: 5 -->
- [x] `headingLevels` 用 `some` 做类型安全比对，intro 命名与 `API_PATTERN` 改读 policy 字段 <!-- id: 6 -->
- [x] 补 8 条 policy 参数矩阵单测与引擎项目名字面量断言 <!-- id: 7 -->
- [x] DocsKit `pnpm typecheck`、`pnpm test` 80/80、`pnpm build` 全绿 <!-- id: 8 -->

## P2 Ghost 迁移

- [x] Ghost 三个函数改 `splitConceptSections` / `diffConceptSections` / `patchConceptSections`，消除同名异义 <!-- id: 9 -->
- [x] 逻辑章节切分换成 `docskit/patch` 的 AST 版并显式传入 `ATOMIC_CARD_SECTIONS` <!-- id: 10 -->
- [x] `parseInternalSections` 与 `splitCurrentBody` 留本地，`patchConceptSections` 继续承担字节保真、幂等与历史块不嵌套 <!-- id: 11 -->
- [x] 15 条章节对账测试逐条等价，builder-reconcile 的 Frontmatter 隔离回归 10/10 通过 <!-- id: 12 -->
- [x] Ghost 宪法 §2.2 补章节切分策略消费边界条款，仿 Late Chunking 判例 <!-- id: 13 -->
- [x] Ghost `pnpm typecheck` 零错、全量 301/301、`pnpm wiki:lint` 1478 文件 23 处存量告警 <!-- id: 14 -->

## P3 TeamWiki 接入新 API

- [x] 新增 `src/compile/section-contract.ts` 收拢策略与文案并暴露两个语义函数，`pipeline.ts` 不再散落传参；`AGENTS.md` §3.1 与 `docs/DESIGN-MATRIX.md` 同步契约 <!-- id: 15 -->
- [x] `tests/verify-section-contract.ts` 挂 `pnpm verify:section` 常驻回归，15 项 verify 与 lint 全绿，`verify:metadata` 临时目录 EPERM 已根治 <!-- id: 16 -->

## 收口

- [x] 三仓验收实跑：DocsKit typecheck / 80 项 test / build，TeamWiki typecheck / 15 项 verify 与 lint，Ghost typecheck / 301 项 test / wiki:lint <!-- id: 17 -->
- [x] tasks 全量勾选回写，proposal 与 design 固化最终决策后结案 <!-- id: 18 -->
- [x] 结案后出示分仓提交建议，等待人类拍板，严禁擅自 push <!-- id: 19 -->
