import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupPendingPaths, filterPendingPaths } from "../src/layers/ingest/snapshot/queue";

describe("groupPendingPaths", () => {
  it("应正确按顶级分类和指定二级目录聚类，并按数量降序排序", () => {
    const rawPaths = [
      "_raw/articles/ai/agent-design.md",
      "_raw/articles/ai/rag-pipeline.md",
      "_raw/articles/finance/etf.md",
      "_raw/douyin/AI存档/agent.md",
      "_raw/douyin/AI存档/prompt.md",
      "_raw/douyin/AI存档/tools.md",
      "_raw/douyin/authors/steve.md",
      "_raw/调研报告/vector-db.md",
    ];

    const groups = groupPendingPaths(rawPaths);

    assert.deepEqual(groups, [
      { group: "articles", count: 3 },
      { group: "douyin/AI存档", count: 3 },
      { group: "调研报告", count: 1 },
      { group: "douyin/authors", count: 1 },
    ]);
  });

  it("当数量相同时应按组名升序稳定排序", () => {
    const rawPaths = [
      "_raw/beta/card.md",
      "_raw/alpha/card.md",
    ];

    const groups = groupPendingPaths(rawPaths);

    assert.deepEqual(groups, [
      { group: "alpha", count: 1 },
      { group: "beta", count: 1 },
    ]);
  });

  it("支持自定义 baseDir 与 subGroupDirs", () => {
    const paths = [
      "sources/wechat/deepseek.md",
      "sources/bilibili/tech/tutorial.md",
    ];

    const groups = groupPendingPaths(paths, {
      baseDir: "sources",
      subGroupDirs: ["bilibili"],
    });

    assert.deepEqual(groups, [
      { group: "bilibili/tech", count: 1 },
      { group: "wechat", count: 1 },
    ]);
  });

  it("处理空队列与单层根目录", () => {
    assert.deepEqual(groupPendingPaths([]), []);
    assert.deepEqual(groupPendingPaths(["_raw/standalone.md"]), [
      { group: "standalone.md", count: 1 },
    ]);
  });
});

describe("filterPendingPaths", () => {
  const pendingPaths = [
    "_raw/articles/RAG-Hybrid-Search.md",
    "_raw/articles/Agent-Memory.md",
    "_raw/douyin/AI存档/RAG技术解析.md",
    "_raw/摘抄/金句.md",
  ];

  it("分类与关键词均未提供时原样返回", () => {
    assert.deepEqual(filterPendingPaths(pendingPaths), pendingPaths);
  });

  it("仅按分类过滤", () => {
    const result = filterPendingPaths(pendingPaths, { category: "articles" });
    assert.deepEqual(result, [
      "_raw/articles/RAG-Hybrid-Search.md",
      "_raw/articles/Agent-Memory.md",
    ]);
  });

  it("仅按关键词过滤（不区分大小写）", () => {
    const result = filterPendingPaths(pendingPaths, { keyword: "rag" });
    assert.deepEqual(result, [
      "_raw/articles/RAG-Hybrid-Search.md",
      "_raw/douyin/AI存档/RAG技术解析.md",
    ]);
  });

  it("分类与关键词交集过滤", () => {
    const result = filterPendingPaths(pendingPaths, {
      category: "articles",
      keyword: "memory",
    });
    assert.deepEqual(result, ["_raw/articles/Agent-Memory.md"]);
  });

  it("交集无匹配时返回空数组", () => {
    const result = filterPendingPaths(pendingPaths, {
      category: "douyin",
      keyword: "not-exist",
    });
    assert.deepEqual(result, []);
  });
});
