import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { auditCardOutlinkDensity } from "../src/layers/governance/lint/outlinks";

describe("auditCardOutlinkDensity", () => {
  it("出链在健康阈值内且关系层均有正文支撑时，不产生告警", () => {
    const nodes = [
      {
        filePath: "wiki/learning/RAG.md",
        relationLinks: ["BM25", "Embedding"],
        bodyWikilinks: ["[[BM25]]", "[[Embedding]]", "[[Cross-Encoder]]"],
      },
    ];

    const issues = auditCardOutlinkDensity(nodes, { maxOutlinks: 8 });
    assert.equal(issues.length, 0);
  });

  it("当出链数量超过设定阈值时报告过载", () => {
    const nodes = [
      {
        filePath: "wiki/learning/AI-Agent.md",
        bodyWikilinks: [
          "[[A]]", "[[B]]", "[[C]]", "[[D]]",
          "[[E]]", "[[F]]", "[[G]]", "[[H]]", "[[I]]",
        ],
      },
    ];

    const issues = auditCardOutlinkDensity(nodes, { maxOutlinks: 8 });
    assert.equal(issues.length, 1);
    assert.equal(issues[0].isOverloaded, true);
    assert.equal(issues[0].totalOutlinks, 9);
    assert.equal(issues[0].unsupportedTargets.length, 0);
  });

  it("当关系层声明了目标但正文未提及时报告 unsupportedTargets", () => {
    const nodes = [
      {
        filePath: "wiki/learning/Prompt.md",
        relationLinks: ["FewShot", "ZeroShot", "CoT"],
        bodyWikilinks: ["[[FewShot]]"],
      },
    ];

    const issues = auditCardOutlinkDensity(nodes, { maxOutlinks: 8 });
    assert.equal(issues.length, 1);
    assert.equal(issues[0].isOverloaded, false);
    assert.equal(issues[0].totalOutlinks, 3);
    assert.deepEqual(issues[0].unsupportedTargets, ["zeroshot", "cot"]);
  });

  it("支持处理带扩展名、带别名和大小写的双链格式对账", () => {
    const nodes = [
      {
        filePath: "wiki/learning/Hybrid.md",
        relationLinks: ["[[wiki/learning/Vector.md|向量检索]]"],
        bodyWikilinks: ["[[Vector#section|向量]]"],
      },
    ];

    const issues = auditCardOutlinkDensity(nodes, { maxOutlinks: 8 });
    assert.equal(issues.length, 0);
  });
});
