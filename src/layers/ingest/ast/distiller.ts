/**
 * AST 结构提取与卡片装配。
 *
 * 引擎只产结构与数据：章节、代码块、表格、摘要。
 * 业务模板、关键词表与兜底文案由调用方注入，见 docskit/presets。
 */

import { isString, sift } from "radash";
import type { Code, Heading, Root, Table } from "mdast";
import { parseMarkdownSafely, splitLines } from "../../../contracts/markdown";
import { POLICY } from "../../../contracts/policy";
import { mdastDeps } from "./mdast";
import { offsetOf, positioned, sliceOf, type PositionedNode } from "./position";
import type { ConceptModeling, DistillExtractor, DistillRenderer } from "../../../contracts/texts";

export type { ConceptModeling } from "../../../contracts/texts";

/** MDAST 原生声明式查询，选择器只在此登记 */
const SELECTORS = Object.freeze({ heading: "heading", code: "code", table: "table" });

export interface ParsedMarkdownSection {
  readonly title: string;
  readonly anchor: string;
  readonly body: string;
  readonly depth: number;
  readonly startOffset: number;
  readonly endOffset: number;
}

export interface ParsedMarkdownAST {
  readonly codeBlocks: readonly string[];
  readonly tables: readonly string[];
  readonly summary: string;
  readonly sections: readonly ParsedMarkdownSection[];
}

export interface ParseMarkdownOptions {
  readonly summary?: DistillExtractor["summary"];
  readonly sectionFilter?: DistillExtractor["sectionFilter"];
}

export interface DistillOptions {
  readonly modeling?: ConceptModeling;
  readonly summary?: string;
  readonly extractor?: DistillExtractor;
  readonly render?: DistillRenderer;
}

const NEUTRAL_EXTRACTOR: DistillExtractor = Object.freeze({
  summary: (_content: string, title: string): string => title,
  sectionFilter: (): boolean => true,
});

const NEUTRAL_RENDERER: DistillRenderer = (ctx) =>
  sift([
    `# ${ctx.title}`,
    ctx.summary,
    ...ctx.sections.map((section) => `## ${section.title}\n\n${section.body}`),
    ...ctx.tables,
    ...ctx.codeBlocks,
  ]).join("\n\n");

const HEADING_PREFIX_RE = /^#{2,3}\s+/;
const ANCHOR_PUNCT_RE = /[\s\p{P}]+/gu;
const REV_SUFFIX_RE = /-rev\d+$/;
const LEADING_DIGITS_RE = /^[0-9\-_]+/;

const titleOf = (content: string, heading: Heading & PositionedNode): string =>
  content
    .slice(offsetOf(heading.position.start), offsetOf(heading.position.end))
    // 正则 `/^#{2,3}\s+/` 剔除行首的 2 到 3 个 # 号前缀及空白，只保留纯标题文字
    .replace(HEADING_PREFIX_RE, "")
    .trim();

const parseASTBody = (
  content: string,
  defaultTitle: string,
  options: ParseMarkdownOptions = {}
): ParsedMarkdownAST => {
  const { fromMarkdown, gfmFromMarkdown, gfm, selectAll } = mdastDeps();
  const tree: Root = fromMarkdown(content, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const extractor = options.summary ?? NEUTRAL_EXTRACTOR.summary;
  const sectionFilter = options.sectionFilter ?? NEUTRAL_EXTRACTOR.sectionFilter;

  const codeBlocks: string[] = [];
  for (const node of positioned(selectAll(SELECTORS.code, tree) as Code[])) {
    if (splitLines(node.value).length >= POLICY.distiller.minCodeLines) {
      codeBlocks.push(sliceOf(content, node));
    }
  }

  const tables = positioned(selectAll(SELECTORS.table, tree) as Table[]).map((node) => sliceOf(content, node));

  // 仅保留二级 (depth=2, ##) 与三级 (depth=3, ###) 标题作为知识要点切块
  const headingItems: Array<{ readonly heading: Heading & PositionedNode; readonly title: string }> = [];
  for (const node of positioned(selectAll(SELECTORS.heading, tree) as Heading[])) {
    if (node.depth !== 2 && node.depth !== 3) continue;
    const title = titleOf(content, node);
    if (sectionFilter(title)) headingItems.push({ heading: node, title });
  }

  const sections: readonly ParsedMarkdownSection[] = headingItems.map(({ heading, title }, idx) => {
    const next = headingItems[idx + 1];
    const endOffset = next ? offsetOf(next.heading.position.start) : content.length;
    return {
      title,
      // 正则 `/[\s\p{P}]+/gu` 将空白与 Unicode 标点符号收敛为连字符 `-`，生成稳定 HTML/Markdown 锚点
      anchor: `#${title.toLowerCase().replace(ANCHOR_PUNCT_RE, "-")}`,
      body: content.slice(offsetOf(heading.position.end), endOffset).trim(),
      depth: heading.depth,
      startOffset: offsetOf(heading.position.start),
      endOffset,
    };
  });

  return { codeBlocks, tables, summary: extractor(content, defaultTitle), sections };
};

/** 结构提取：章节、代码块、表格，零业务词表与零自造文案 */
export function parseMarkdownWithAST(
  rawContent: string,
  defaultTitle: string,
  options: ParseMarkdownOptions = {}
): ParsedMarkdownAST {
  const { content } = parseMarkdownSafely(rawContent);
  return parseASTBody(content, defaultTitle, options);
}

/** 卡片装配：默认中性结构，注入业务渲染器后输出对应模板 */
export function distillMarkdownContent(
  rawMarkdown: string,
  cardTitle: string,
  options: DistillOptions = {}
): string {
  const { modeling = "ipo", summary: customSummary, extractor, render = NEUTRAL_RENDERER } = options;
  const { data: fm, content } = parseMarkdownSafely(rawMarkdown);
  const cleanTitle = (isString(fm.title) && fm.title ? fm.title : cardTitle)
    // 正则 `/-rev\d+$/` 剥离快照版本后缀（如 `-rev2`）
    .replace(REV_SUFFIX_RE, "")
    // 正则 `/^[0-9\-_]+/` 剥离抓取文件名前缀的序号与下划线
    .replace(LEADING_DIGITS_RE, "")
    .trim();

  const parsed = parseASTBody(content, cleanTitle, extractor);
  return render({
    title: cleanTitle,
    summary: customSummary || parsed.summary,
    modeling,
    sections: parsed.sections,
    codeBlocks: parsed.codeBlocks,
    tables: parsed.tables,
  });
}
