# Proposal: 沉淀素材队列分布与出链密度治理算法

- **Change ID**: `ingest-queue-grouping-and-outlink-governance`
- **Status**: in-progress
- **Created**: 2026-11-18
- **Authors**: Technical Lead / Architect (Pairing with Antigravity)

---

## 1. 契约背景与设计动机

通过对 Ghost 知识库近期在批量炼化、待炼化素材盘点以及全库卡片拓扑收敛的实战演化进行审查，提炼出两项高度通用、纯计算且无外部副作用的底层能力下沉至 DocsKit：

1. **素材队列聚合与多维交集过滤 (`docskit/snapshot`)**：
   - 彻底消灭上层业务与 Agent 在终端中手写脚本切分路径、数目录数量的脆弱代码；
   - 提供 `groupPendingPaths` 纯路径聚合函数，支持基于 POSIX 路径层级的结构化分布大盘统计（如第一级分类、特定目录二级归类等），并按数量降序与名称升序稳定排序；
   - 提供 `filterPendingPaths` 纯路径交集过滤函数，支持按目录前缀（category）和大小写不敏感子串（keyword）提取待办子集。

2. **卡片出链过载与正文支撑对账巡检 (`docskit/lint`)**：
   - 随着知识库原子概念卡片持续增长，单张卡片出链过多（如超过 8 条）会稀释知识密度；且容易出现 Frontmatter 关系层声明了出链，但正文未提及/无实质支撑的悬空弱关联；
   - 提供 `auditCardOutlinkDensity` 纯函数，检查概念卡的出链密度是否超标，并对比 Frontmatter 关系层与正文提及双链集合，标记出正文无支撑的悬空出链（unsupported links）；
   - 在 `contracts/policy.ts` 中声明 `lint.maxOutlinks` 默认阈值（8 条）。

---

## 2. 验收清单

- [x] 在 `src/contracts/policy.ts` 中增加 `lint.maxOutlinks = 8` 策略真理源；
- [x] 在 `src/layers/ingest/snapshot/queue.ts` 中实现 `groupPendingPaths` 与 `filterPendingPaths`；并在 `src/layers/ingest/snapshot/index.ts` 导出；
- [x] 在 `src/layers/governance/lint/outlinks.ts` 中实现 `auditCardOutlinkDensity`；并在 `src/layers/governance/lint/index.ts` 导出；
- [x] 在 `src/index.ts` 根 barrel 导出新增公共函数与契约类型；
- [x] 编写全面的单元测试（覆盖多级目录聚合、边界条件、过滤交集、出链过载与正文未支撑对账）；
- [x] 验证 `pnpm test` / `pnpm typecheck` / `pnpm build` 全绿（93 pass / 0 fail）；
- [x] 更新 `AGENTS.md` 与 OpenSpec 记录。
