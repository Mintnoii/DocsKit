import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applySectionPatch,
  buildBigramProfile,
  buildNgramProfile,
  buildNgramVocabulary,
  buildTombstoneIndex,
  computeBigramDiceSimilarity,
  computeBigramProfileDice,
  computeContentHash,
  computeNgramProfileSimilarity,
  computeNgramSimilarity,
  computeQueryProjectedNgramSimilarity,
  computeTextNgramSimilarity,
  cosineSimilarityVectors,
  createOKFConceptMetadata,
  diffDocumentSections,
  evaluateDedupGate,
  findHighSimilarityCardPairs,
  findMostSimilarVector,
  indexBidirectionalGraph,
  isTombstoneHit,
  isVersionNewer,
  normalizeMarkdownContent,
  parseSections,
  rankDocumentsByNgramVector,
  runPipeline,
  textToNgramVector,
} from "../src/index";

describe("重构回归：逻辑去伪存真与公共底座一致性", () => {
  it("patch 模式应保留旧卡片 frontmatter 并把废弃声明落进元数据", async () => {
    const existing = `---
title: 旧卡
created: 2026-01-01
---

## 1. 旧章节
旧内容。
`;
    const incoming = `---
title: 旧卡
---

## 2. 新章节
新内容。
`;

    const res = await runPipeline(incoming, {
      title: "旧卡",
      compileMode: "patch",
      existingContent: existing,
      features: { deprecationNotice: true },
    });

    assert.equal(res.action, "PATCHED");
    assert.equal(res.frontmatter.created, "2026-01-01");
    assert.match(res.fullMarkdown, /deprecation_warning:/);
    assert.match(res.content, /\[!WARNING\]/);
    assert.ok(!res.content.includes("## 引言与前言"));
  });

  it("章节切分走 MDAST，代码块内的 ## 注释不得被误判为标题", () => {
    const raw = `## 1. 真实章节

\`\`\`ts
// ## 假标题
const x = 1;
\`\`\`

## 2. 第二章节
正文。`;

    assert.deepEqual(
      parseSections(raw).map((section) => section.title),
      ["## 1. 真实章节", "## 2. 第二章节"]
    );

    const patch = applySectionPatch(raw, diffDocumentSections(raw, raw));
    assert.ok(!patch.includes("## 假标题\n\n"));
  });

  it("OKF 构造函数不得伪造未经上游评估的 status 与 confidence", () => {
    const meta = createOKFConceptMetadata({ title: "测试概念", summary: "测试摘要" });
    assert.equal(meta.status, undefined);
    assert.equal(meta.confidence, undefined);
    assert.equal(meta.modeling, "ipo");
  });

  it("去重门禁与混合检索消费同一份 N-gram 相似度实现", () => {
    assert.equal(
      computeNgramSimilarity("向量数据库", "向量数据库"),
      computeTextNgramSimilarity("向量数据库", "向量数据库")
    );
    assert.equal(computeBigramDiceSimilarity("知识图谱", "知识图谱"), 1);
  });

  it("预计算 N-gram 与 Bigram 画像及查询投影余弦应与基线函数严格数值等价", () => {
    const pairs: Array<[string, string]> = [
      ["AST 增量编译与混合检索", "编译型知识库检索 AST 管道"],
      ["Hello, World!", "hello world"],
      ["a", "ab"],
      ["", "非空"],
      ["---", "   "],
    ];

    for (const [left, right] of pairs) {
      const profileSim = computeNgramProfileSimilarity(
        buildNgramProfile(left),
        buildNgramProfile(right)
      );
      const directSim = computeTextNgramSimilarity(left, right);
      assert.ok(Math.abs(profileSim - directSim) < 1e-12);

      const vocab = buildNgramVocabulary([left]);
      const denseCosine = cosineSimilarityVectors(
        textToNgramVector(left, vocab),
        textToNgramVector(right, vocab)
      );
      const projected = computeQueryProjectedNgramSimilarity(buildNgramProfile(left), right);
      assert.ok(Math.abs(projected - denseCosine) < 1e-12);

      const diceProfile = computeBigramProfileDice(
        buildBigramProfile(left),
        buildBigramProfile(right)
      );
      const diceDirect = computeBigramDiceSimilarity(left, right);
      assert.ok(Math.abs(diceProfile - diceDirect) < 1e-12);
    }
  });

  it("双向图谱索引不得 mutate 调用方传入的卡片对象", () => {
    const cards = [
      { title: "A", outboundLinks: ["B"], backlinks: [] as string[] },
      { title: "B", outboundLinks: [] as string[], backlinks: [] as string[] },
    ];
    const graph = indexBidirectionalGraph(cards);

    assert.deepEqual(graph.get("B")?.backlinks, ["A"]);
    assert.deepEqual(cards[0].backlinks, []);
    assert.deepEqual(cards[1].backlinks, []);
  });

  it("版本兜底比对不得把「不相等」误判为递增", () => {
    assert.equal(isVersionNewer("alpha", "beta"), false);
    assert.equal(isVersionNewer("rev10", "rev9"), true);
  });

  it("runPipeline 门禁 A 在人工锁定时跳过编译并输出正文哈希与元数据", async () => {
    const existingHumanLock = `---
title: 人工锁定卡
lock: human
---

锁定正文内容。
`;
    const res1 = await runPipeline("新输入内容", {
      title: "人工锁定卡",
      existingContent: existingHumanLock,
    });
    assert.equal(res1.action, "SKIPPED_HUMAN_LOCK");
    assert.equal(res1.skipped, true);
    assert.equal(res1.skipReason, "LOCKED_BY_HUMAN");
    assert.equal(res1.content, "锁定正文内容。");
    assert.equal(res1.bodyHash, computeContentHash("锁定正文内容。"));
    assert.equal(res1.frontmatter.lock, "human");

    const existingBoolLock = `---\ntitle: 布尔锁\nlocked: true\n---\n\n`;
    const res2 = await runPipeline("新输入内容", {
      title: "布尔锁",
      existingContent: existingBoolLock,
    });
    assert.equal(res2.action, "SKIPPED_HUMAN_LOCK");
    assert.equal(res2.bodyHash, null);
  });

  it("级联去重与向量池匹配在优化路径下保持精确结果", () => {
    const items = [
      { title: "Vector Search", aliases: ["稠密检索"], summary: "混合语义检索与向量召回" },
      { title: "AST Parser", summary: "Markdown 语法树解析" },
    ];

    const exact = evaluateDedupGate({ title: "vector search" }, items);
    assert.equal(exact.action, "MERGE_PATCH");
    assert.equal(exact.reason, "exact_title_hit");

    const alias = evaluateDedupGate({ title: "稠密检索" }, items);
    assert.equal(alias.action, "MERGE_PATCH");
    assert.equal(alias.reason, "alias_hit");

    const fuzzy = evaluateDedupGate({ title: "Vector Serch" }, items);
    assert.equal(fuzzy.action, "MERGE_PATCH");
    assert.equal(fuzzy.reason, "fuzzy_hit");

    const miss = evaluateDedupGate({ title: "完全无关概念", summary: "无关摘要" }, items);
    assert.equal(miss.action, "CREATE_NEW");
    assert.equal(miss.reason, "below_threshold");

    const bestFromObj = findMostSimilarVector([1, 0], { a: [0.2, 0.9], b: [0.9, 0.1] });
    assert.equal(bestFromObj?.name, "b");
    const bestFromMap = findMostSimilarVector([0, 1], new Map([["x", [0.1, 0.95]], ["y", [0.8, 0.2]]]));
    assert.equal(bestFromMap?.name, "x");
    assert.equal(findMostSimilarVector([1, 0], {}), null);
  });

  it("墓碑索引构建与命中规则、高相似卡片对、N-gram 排序与图谱 ID 索引正确", () => {
    const index = buildTombstoneIndex([
      {
        identifier: "rec-1",
        externalId: "ext-1",
        sha256: "deadbeef",
        sourceUrl: "https://example.com/post/1?utm_source=x",
        title: "低质广告文",
        entry: "_raw/a.md",
        reason: "noise",
        ignoredAt: "2026-01-01",
      },
    ]);
    assert.equal(isTombstoneHit({ sourceUrl: "https://example.com/post/1?ref=y" }, index).matchedBy, "sourceUrl");
    assert.equal(isTombstoneHit({ externalId: "ext-1" }, index).matchedBy, "externalId");
    assert.equal(isTombstoneHit({ sha256: "deadbeef" }, index).matchedBy, "sha256");
    assert.equal(isTombstoneHit({ title: "低质广告文" }, index).matchedBy, "title");
    assert.equal(isTombstoneHit({ title: "正常文章" }, index).hit, false);

    const pairs = findHighSimilarityCardPairs([
      { id: "1", title: "向量检索算法", vector: [1, 0] },
      { id: "2", title: "完全不同的标题", vector: [0.99, 0.14] },
      { id: "3", title: "知识图谱索引" },
      { id: "4", title: "知识图谱索引器" },
    ], { similarityThreshold: 0.8 });
    assert.ok(pairs.some((p) => p.cardA === "向量检索算法" && p.cardB === "完全不同的标题"));
    assert.ok(pairs.some((p) => p.cardA === "知识图谱索引" && p.cardB === "知识图谱索引器"));

    const ranked = rankDocumentsByNgramVector("AST 语法树解析", [
      { id: "d1", title: "无关", searchBody: "美食烹饪菜谱" },
      { id: "d2", title: "相关", searchBody: "基于 AST 语法树解析 Markdown 文档" },
    ]);
    assert.equal(ranked[0].id, "d2");
    assert.equal(rankDocumentsByNgramVector("", [{ id: "d1", title: "a", searchBody: "b" }])[0].score, 0);

    const graph = indexBidirectionalGraph([
      { id: "n1", title: "Node 1", outboundLinks: ["n2"], backlinks: [] as string[] },
      { id: "n2", title: "Node 2", outboundLinks: [], backlinks: [] as string[] },
    ]);
    assert.deepEqual(graph.get("n2")?.backlinks, ["n1"]);
  });

  it("normalizeMarkdownContent 与 diffDocumentSections 保持附件/链接转换与废弃章节警告", () => {
    const norm = normalizeMarkdownContent(
      `:::tip 提示\n第一行\n:::\n\n[报告](https://example.com/a.pdf) 和 [主页](https://example.com)`,
      {
        transformLink: (url, text) => (url === "https://example.com" ? `[${text}](https://local.test)` : null),
      }
    );
    assert.equal(norm.stats.calloutsCount, 1);
    assert.equal(norm.stats.attachmentsCount, 1);
    assert.equal(norm.stats.linksTransformedCount, 1);
    assert.match(norm.cleanContent, /\[!TIP\] 提示/);
    assert.match(norm.cleanContent, /https:\/\/local\.test/);

    const oldDoc = `## 1. 接口说明\n\n\`legacyApi()\` 已提供。\n`;
    const newDoc = `## 1. 接口说明\n\n\`modernApi()\` 已替换。\n`;
    const diff = diffDocumentSections(oldDoc, newDoc, "API 文档");
    assert.equal(diff.hasDeprecated, true);
    assert.ok(diff.deprecatedDetails.includes("api_removed"));
    const patched = applySectionPatch(oldDoc, diff, { appendDeprecatedWarning: true });
    assert.match(patched, /\[!WARNING\]/);
  });
});
