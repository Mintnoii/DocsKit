import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SECTION_POLICY } from "../src/contracts/section-policy";
import { VERSIONED_DOC_SECTIONS, ATOMIC_CARD_SECTIONS } from "../src/presets/section-policies";
import { ZH_CN_SECTION_TEXTS } from "../src/presets/zh-cn";
import {
  parseSections,
  diffDocumentSections,
  applySectionPatch,
} from "../src/layers/compile/patch/section-patcher";

const RAW = [
  "---",
  'title: "demo"',
  "---",
  "# Demo",
  "",
  "这是导言。",
  "",
  "## 一级章节",
  "",
  "`foo(bar)` 可以调用。",
  "",
  "### 子章节",
  "",
  "子内容。",
  "",
  "## 另一章节",
  "",
  "保持不变。",
  "",
].join("\n");

const walk = (dir: string): readonly string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });

describe("SectionPolicy 契约与预设", () => {
  it("默认策略与版本文档预设共享同一实例，H2 与 H3 都独立成节", () => {
    assert.strictEqual(VERSIONED_DOC_SECTIONS, DEFAULT_SECTION_POLICY);
    const sections = parseSections(RAW);
    assert.ok(sections.some((section) => section.title === "## 一级章节"));
    assert.ok(sections.some((section) => section.title === "### 子章节"));
    assert.equal(sections[0]?.title, "## Introduction");
  });

  it("原子卡预设只切 H2，H3 留在父章节内容里", () => {
    const sections = parseSections(RAW, ZH_CN_SECTION_TEXTS, ATOMIC_CARD_SECTIONS);
    assert.ok(!sections.some((section) => section.title.startsWith("###")));
    const parent = sections.find((section) => section.title === "## 一级章节");
    assert.ok(parent?.content.includes("### 子章节"));
    assert.equal(sections[0]?.title, "");
  });

  it("leading 命名让导言退出章节对账", () => {
    const changedRaw = RAW.replace("这是导言。", "导言被改写了。");
    const neutral = diffDocumentSections(RAW, changedRaw);
    assert.ok(neutral.modifiedSections.some((item) => item.title === "## Introduction"));
    const leading = diffDocumentSections(RAW, changedRaw, "", ZH_CN_SECTION_TEXTS, ATOMIC_CARD_SECTIONS);
    assert.equal(leading.action, "NO_OP");
  });

  it("关闭 API 签名检测后，签名消失只报 UPDATED", () => {
    const oldApi = "## 接口\n\n`foo(bar)` 可用。\n";
    const newApi = "## 接口\n\n改了写法。\n";
    const detected = diffDocumentSections(oldApi, newApi, "", ZH_CN_SECTION_TEXTS, VERSIONED_DOC_SECTIONS);
    assert.equal(detected.modifiedSections[0]?.type, "DEPRECATED");
    const ignored = diffDocumentSections(oldApi, newApi, "", ZH_CN_SECTION_TEXTS, ATOMIC_CARD_SECTIONS);
    assert.equal(ignored.modifiedSections[0]?.type, "UPDATED");
  });

  it("preserveRawText 保留章节原始切片的前导空白", () => {
    const spaced = "## 章节\n\n  内容带空白  \n\n";
    const trimmed = parseSections(spaced, ZH_CN_SECTION_TEXTS, VERSIONED_DOC_SECTIONS);
    const kept = parseSections(spaced, ZH_CN_SECTION_TEXTS, ATOMIC_CARD_SECTIONS);
    assert.equal(trimmed.find((section) => section.title === "## 章节")?.content, "内容带空白");
    assert.equal(kept.find((section) => section.title === "## 章节")?.content, "\n\n  内容带空白");
  });

  it("applySectionPatch 与 diff 同 policy 时引言命名一致", () => {
    const changedRaw = RAW.replace("保持不变。", "内容更新了。");
    const diff = diffDocumentSections(RAW, changedRaw, "", ZH_CN_SECTION_TEXTS, ATOMIC_CARD_SECTIONS);
    const patched = applySectionPatch(RAW, diff, {
      texts: ZH_CN_SECTION_TEXTS,
      policy: ATOMIC_CARD_SECTIONS,
    });
    assert.ok(!patched.includes("## 引言"));
    assert.ok(!patched.includes("## Introduction"));
    assert.ok(patched.includes("内容更新了。"));
  });

  it("预设与默认策略全部冻结", () => {
    assert.ok(Object.isFrozen(DEFAULT_SECTION_POLICY));
    assert.ok(Object.isFrozen(VERSIONED_DOC_SECTIONS));
    assert.ok(Object.isFrozen(ATOMIC_CARD_SECTIONS));
    assert.ok(Object.isFrozen(ATOMIC_CARD_SECTIONS.headingLevels));
  });

  it("引擎层非注释行不出现业务项目名字面量", () => {
    const offenders = [...walk("src/layers"), ...walk("src/foundation")].flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, idx) =>
          /(PKM|TeamWiki|Ghost)/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)
            ? [`${file}:${idx + 1}: ${line.trim()}`]
            : []
        )
    );
    assert.deepEqual(offenders, []);
  });
});
