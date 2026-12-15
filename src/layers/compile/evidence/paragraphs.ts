/**
 * 段落级证据锚点的确定性切分，模型不参与定位。
 *
 * 硬契约：生成方与复算方必须传入同一份规范化文本。
 * 函数只做 CRLF 抹平与段落归一化，不剥离 Frontmatter，也不做额外清洗。
 */

import { collapseWhitespace, splitLines } from "../../../contracts/markdown";
import { computeShortHash } from "../../../foundation/hash";
import {
  resolveEvidenceOptions,
  type AnchorParagraph,
  type EvidenceOptions,
  type ResolvedEvidenceOptions,
} from "./contracts";

interface Heading {
  readonly level: number;
  readonly text: string;
}

const FENCE_RE = /^(```|~~~)/;
const INLINE_LINK_RE = /^!?\[[^\]]*\]\([^)]*\)$/;
const TABLE_ALIGN_RE = /^:?-+:?$/;
const HTML_COMMENT_START_RE = /^<!--/;
const BOLD_RE = /(\*\*|__)(.*?)\1/g;
const ITALIC_RE = /(\*|_)(.*?)\1/g;
const INLINE_CODE_RE = /`([^`]+)`/g;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;

const isFenceLine = (trimmed: string): boolean => FENCE_RE.test(trimmed);

const isInlineOnly = (trimmed: string): boolean => INLINE_LINK_RE.test(trimmed);

const isTableDivider = (trimmed: string): boolean => {
  if (!trimmed.includes("|")) return false;
  const cells = trimmed.split("|");
  if (cells.length <= 1) return false;
  for (const cell of cells) {
    const c = cell.trim();
    if (c !== "" && !TABLE_ALIGN_RE.test(c)) return false;
  }
  return true;
};

const stripInlineMarks = (text: string): string =>
  collapseWhitespace(
    text
      .replace(BOLD_RE, "$2")
      .replace(ITALIC_RE, "$2")
      .replace(INLINE_CODE_RE, "$1")
  );

const normalizeParagraph = (lines: readonly string[]): string => {
  const kept: string[] = [];
  let inComment = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (inComment) {
      if (trimmed.includes("-->")) inComment = false;
      continue;
    }
    if (HTML_COMMENT_START_RE.test(trimmed)) {
      if (!trimmed.includes("-->")) inComment = true;
      continue;
    }
    if (!isFenceLine(trimmed) && !isInlineOnly(trimmed) && !isTableDivider(trimmed)) {
      kept.push(line);
    }
  }
  return kept.length === 0 ? "" : stripInlineMarks(kept.join(" "));
};

const parseHeading = (line: string): Heading | null => {
  const matched = HEADING_RE.exec(line);
  return matched ? { level: matched[1].length, text: matched[2].trim() } : null;
};

const headingPathOf = (headings: readonly Heading[], root: string): string =>
  headings.length === 0 ? root : headings.map((heading) => heading.text).join(" > ");

/**
 * 将 Markdown 切分为带层级标题路径与哈希指纹的可定位段落序列
 * 段落号在同级标题下递增，空段自动跳过
 */
export const splitAnchorableParagraphs = (
  markdown: string,
  options: EvidenceOptions = {}
): readonly AnchorParagraph[] => {
  const resolved: ResolvedEvidenceOptions = resolveEvidenceOptions(options);
  const lines = splitLines(markdown);
  const headings: Heading[] = [];
  let currentHeadingPath = resolved.rootHeadingPath;
  const indices = new Map<string, number>();
  let block: string[] = [];
  const paragraphs: AnchorParagraph[] = [];

  const flush = (): void => {
    if (block.length === 0) return;
    const text = normalizeParagraph(block);
    block = [];
    if (text.length < resolved.minParagraphLength) return;

    const index = (indices.get(currentHeadingPath) ?? 0) + 1;
    indices.set(currentHeadingPath, index);
    paragraphs.push({
      anchor: `${currentHeadingPath}#p${index}`,
      headingPath: currentHeadingPath,
      index,
      text,
      hash: computeShortHash(text, resolved.hashLength),
    });
  };

  for (const line of lines) {
    const heading = parseHeading(line);
    if (heading) {
      flush();
      while (headings.length > 0 && headings[headings.length - 1].level >= heading.level) {
        headings.pop();
      }
      headings.push(heading);
      currentHeadingPath = headingPathOf(headings, resolved.rootHeadingPath);
      continue;
    }

    if (line.trim() === "") {
      flush();
    } else {
      block.push(line);
    }
  }

  flush();
  return paragraphs;
};
