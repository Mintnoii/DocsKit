import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  rrfFuseScores,
  rrfFuseWeightedScores,
  executeHybridRankPipeline,
  type HybridSearchableDocument,
  type HybridRankingChannel,
  type RerankConfig,
} from "../src/index";

const makeDocs = (count: number): HybridSearchableDocument[] =>
  Array.from({ length: count }, (_, idx) => ({
    id: `doc_${idx + 1}`,
    title: `文档 ${idx + 1}`,
    searchBody: `正文内容 ${idx + 1}`,
  }));

afterEach(() => {
  delete process.env.SILICONFLOW_API_KEY;
});

describe("加权 RRF 与精确锚点保护槽位", () => {
  it("加权 RRF 数值边界：k=60 时 q0 #1 (w=2.0) 与 3 路改写各 #1 vs #5 的翻转关系", () => {
    const k = 60;
    const q0Top1 = rrfFuseWeightedScores([1, undefined, undefined, undefined], [2.0, 0.7, 0.7, 0.7], k);
    const rewrite3Top1 = rrfFuseWeightedScores([undefined, 1, 1, 1], [2.0, 0.7, 0.7, 0.7], k);
    const rewrite3Top5 = rrfFuseWeightedScores([undefined, 5, 5, 5], [2.0, 0.7, 0.7, 0.7], k);

    assert.ok(Math.abs(q0Top1 - 2.0 / 61) < 1e-12);
    assert.ok(Math.abs(rewrite3Top1 - 2.1 / 61) < 1e-12);
    assert.ok(Math.abs(rewrite3Top5 - 2.1 / 65) < 1e-12);

    // 3 路改写均排 #1 时以 2.1/61 > 2.0/61 反超；跌到 #5 时 2.1/65 < 2.0/61 被 q0 #1 翻盘
    assert.ok(rewrite3Top1 > q0Top1);
    assert.ok(q0Top1 > rewrite3Top5);

    // 未上榜、非正排名或非正权重均贡献 0
    assert.equal(rrfFuseWeightedScores([undefined, 0, -1, 1], [2.0, 1.0, 1.0, 0]), 0);
  });

  it("多路加权通道下 q0 锚定与 protectedDocIds 截断前保底进入结果", async () => {
    const docs = makeDocs(15);
    const rewriteHits = docs.slice(0, 12).map((doc, idx) => ({ id: doc.id, score: 100 - idx }));
    const q0Exact = [{ id: "doc_15", score: 10 }];

    const channels: HybridRankingChannel[] = [
      { results: q0Exact, weight: 2.0 },
      { results: rewriteHits, weight: 0.7 },
      { results: rewriteHits, weight: 0.7 },
      { results: rewriteHits, weight: 0.7 },
    ];

    // 不带保护槽位时，doc_15 排在 12 条改写高亮文档之后，会被 candidateLimit=3 截断挤出
    const withoutProtection = await executeHybridRankPipeline("精确法条 q0", docs, q0Exact, [], {
      candidateLimit: 3,
      channels,
    });
    assert.equal(withoutProtection.length, 3);
    assert.ok(!withoutProtection.some((item) => item.id === "doc_15"));

    // 开启 protectedDocIds 后，doc_15 在截断前物理并入候选池并保底进入结果，且不重复
    const withProtection = await executeHybridRankPipeline("精确法条 q0", docs, q0Exact, [], {
      candidateLimit: 3,
      channels,
      protectedDocIds: ["doc_15", "doc_15"],
    });
    assert.equal(withProtection.length, 3);
    assert.deepEqual(
      withProtection.map((item) => item.id),
      ["doc_1", "doc_2", "doc_15"]
    );
  });

  it("启用 rerank 时 protectedDocIds 进入精排池且一律使用原查询 q0 打分", async () => {
    process.env.SILICONFLOW_API_KEY = "sk-q0-anchor";
    const docs = makeDocs(14);
    const rewriteHits = docs.slice(0, 12).map((doc, idx) => ({ id: doc.id, score: 100 - idx }));
    const q0Exact = [{ id: "doc_14", score: 10 }];

    let capturedQuery = "";
    let capturedDocs: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        documents: string[];
      };
      capturedQuery = body.query;
      capturedDocs = body.documents;
      const targetIndex = body.documents.findIndex((text) => text.includes("文档 14"));
      return new Response(
        JSON.stringify({
          results: body.documents.map((_, idx) => ({
            index: idx,
            relevance_score: idx === targetIndex ? 0.99 : 0.1,
          })),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const rerankConfig: RerankConfig = {
      enabled: true,
      backend: "siliconflow",
      model: "BAAI/bge-reranker-v2-m3",
      httpEndpoint: "https://api.siliconflow.cn/v1/rerank",
      topK: 4,
    };

    try {
      const results = await executeHybridRankPipeline("原始查询 q0", docs, q0Exact, [], {
        candidateLimit: 3,
        channels: [
          { results: q0Exact, weight: 2.0 },
          { results: rewriteHits, weight: 0.7 },
          { results: rewriteHits, weight: 0.7 },
          { results: rewriteHits, weight: 0.7 },
        ],
        protectedDocIds: ["doc_14"],
        rerank: rerankConfig,
        rerankCache: false,
      });

      assert.equal(capturedQuery, "原始查询 q0");
      assert.ok(capturedDocs.some((text) => text.includes("文档 14")));
      assert.equal(results[0].id, "doc_14");
      assert.equal(results[0].rerank?.applied, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("默认两路调用结果与改动前完全一致（向后兼容）", async () => {
    const docs = makeDocs(4);
    const bm25 = [
      { id: "doc_1", score: 8.5 },
      { id: "doc_2", score: 6.0 },
      { id: "doc_3", score: 0.05 }, // 低于 bm25MinScore(0.1)，不计入
    ];
    const vector = [
      { id: "doc_2", score: 0.9 },
      { id: "doc_4", score: 0.8 },
      { id: "doc_1", score: 0.15 }, // 低于 vectorMinScore(0.2)，不计入
    ];

    const results = await executeHybridRankPipeline("兼容探针", docs, bm25, vector, {
      candidateLimit: 5,
    });

    assert.deepEqual(
      results.map((item) => ({
        id: item.id,
        rrfScore: item.rrfScore,
        bm25Rank: item.bm25Rank,
        vectorRank: item.vectorRank,
      })),
      [
        {
          id: "doc_2",
          rrfScore: rrfFuseScores(2, 1, 60),
          bm25Rank: 2,
          vectorRank: 1,
        },
        {
          id: "doc_1",
          rrfScore: rrfFuseScores(1, undefined, 60),
          bm25Rank: 1,
          vectorRank: undefined,
        },
        {
          id: "doc_4",
          rrfScore: rrfFuseScores(undefined, 2, 60),
          bm25Rank: undefined,
          vectorRank: 2,
        },
      ]
    );
  });
});
