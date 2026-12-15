/**
 * Markdown 归一：Callout 结构转换、附件抽取、链接改写与结构统计。
 *
 * 附件占位、附录表头与提示语由 NormalizeTexts 注入，引擎内零业务文案。
 * 节点位置契约统一走 ast/position，杜绝非空断言与手搓递归。
 */

import { extname } from "pathe";
import { sort } from "radash";
import type { Code, Link, Root, Text } from "mdast";
import { parseMarkdownSafely, renderMarkdownTable, splitLines } from "../../../contracts/markdown";
import { NEUTRAL_LABELS, type AppendixRenderer, type NormalizeTexts } from "../../../contracts/texts";
import { mdastDeps, type MdastDeps } from "./mdast";
import { offsetOf, positioned, type PositionedNode } from "./position";

const SELECTORS = Object.freeze({ link: "link", table: "table", code: "code", text: "text" });

const BINARY_EXTENSIONS = new Set([
  ".zip", ".tar", ".gz", ".exe", ".apk", ".dmg", ".pdf", ".docx", ".xlsx", ".pptx",
]);

/**
 * @example
 * ":::tip 核心建议\n请遵循。\n:::" → "> [!TIP] 核心建议\n> 请遵循。\n"
 * 只做容器到 GitHub Alerts 的结构转换，标题与正文原样来自输入。
 */
const CALLOUT_CONTAINER = /:::([a-zA-Z]+)(?:[ \t]+([^\n]+))?\n+([\s\S]*?):::/g;

/**
 * 匹配以 `> 💡` 开头的旧式表情提示行，统一替换为标准 GitHub Alert `> [!NOTE] `
 */
const CALLOUT_TIP = /> 💡[ \t]*/g;

export interface MarkdownAttachment {
  readonly name: string;
  readonly url: string;
  readonly ext: string;
}

export interface NormalizeOptions {
  readonly extractAttachments?: boolean;
  readonly transformLink?: (url: string, text: string) => string | null;
  readonly texts?: NormalizeTexts;
}

export interface MarkdownStructureStats {
  readonly calloutsCount: number;
  readonly tablesCount: number;
  readonly mermaidCount: number;
  readonly codeBlocksCount: number;
  readonly attachmentsCount: number;
  readonly linksTransformedCount: number;
}

export interface MarkdownNormalizeResult {
  readonly frontmatter: Readonly<Record<string, unknown>>;
  readonly cleanContent: string;
  readonly attachments: ReadonlyArray<MarkdownAttachment>;
  readonly stats: MarkdownStructureStats;
}

const NEUTRAL_APPENDIX: AppendixRenderer = (attachments) =>
  renderMarkdownTable({
    headers: ["#", "Name", "Format", "URL"],
    align: ["center", "left", "center", "left"],
    rows: attachments.map((att, idx) => [
      idx + 1,
      `\`${att.name}\``,
      `\`.${att.ext}\``,
      `[raw](${att.url})`,
    ]),
  });

const NEUTRAL_TEXTS: NormalizeTexts = Object.freeze({
  attachmentBadge: (name: string): string => `[attachment: ${name}]`,
  downloadPrefix: "",
  appendix: NEUTRAL_APPENDIX,
  attachmentFallback: NEUTRAL_LABELS.attachmentFallback,
});

interface LinkReplacement {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

const isBinaryLink = (link: Link): boolean => BINARY_EXTENSIONS.has(extname(link.url).toLowerCase());

const textOfLink = (link: Link, selectAll: MdastDeps["selectAll"]): string =>
  (selectAll(SELECTORS.text, link) as Text[]).map((node) => node.value).join("");

const replacementOf = (link: Link & PositionedNode, replacement: string): LinkReplacement => ({
  start: offsetOf(link.position.start),
  end: offsetOf(link.position.end),
  replacement,
});

const COLLAPSE_NEWLINES_RE = /\n{3,}/g;

const standardizeCallouts = (text: string): { readonly preprocessedText: string; readonly calloutsCount: number } => {
  let containerCount = 0;
  const containerReplaced = text.includes(":::")
    ? text.replace(
        CALLOUT_CONTAINER,
        (_match, type: string, title: string | undefined, body: string = "") => {
          containerCount++;
          const alertType = type.toUpperCase();
          const header = title?.trim() ? `> [!${alertType}] ${title.trim()}` : `> [!${alertType}]`;
          const formattedBody = splitLines(body.trim()).map((line) => `> ${line}`).join("\n");
          return `${header}\n${formattedBody}\n`;
        }
      )
    : text;

  let tipCount = 0;
  const preprocessedText = containerReplaced.includes("> 💡")
    ? containerReplaced.replace(CALLOUT_TIP, () => {
        tipCount++;
        return "> [!NOTE] ";
      })
    : containerReplaced;

  return {
    preprocessedText,
    calloutsCount: containerCount + tipCount,
  };
};

const applyReplacements = (text: string, replacements: readonly LinkReplacement[]): string => {
  if (replacements.length === 0) return text;
  const sorted = sort(replacements, (rep) => rep.start);
  const chunks: string[] = [];
  let cursor = 0;
  for (const rep of sorted) {
    if (rep.start > cursor) chunks.push(text.slice(cursor, rep.start));
    chunks.push(rep.replacement);
    cursor = rep.end;
  }
  if (cursor < text.length) chunks.push(text.slice(cursor));
  return chunks.join("");
};

/**
 * 结构化解析并规范化原始 Markdown 正文
 * 提取附件二进制链接、替换为徽标并在文末追加附件清单，标准化 Callout 语法块
 */
export function normalizeMarkdownContent(
  rawMarkdown: string,
  options: NormalizeOptions = {}
): MarkdownNormalizeResult {
  const { extractAttachments = true, transformLink, texts = NEUTRAL_TEXTS } = options;
  const { data: frontmatter, content } = parseMarkdownSafely(rawMarkdown);
  const { preprocessedText, calloutsCount } = standardizeCallouts(content);
  const { fromMarkdown, gfmFromMarkdown, gfm, selectAll } = mdastDeps();

  const tree: Root = fromMarkdown(preprocessedText, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });

  const codeNodes = positioned(selectAll(SELECTORS.code, tree) as Code[]);
  const tablesCount = selectAll(SELECTORS.table, tree).length;
  const links = positioned(selectAll(SELECTORS.link, tree) as Link[]);
  const attachments: MarkdownAttachment[] = [];
  const replacements: LinkReplacement[] = [];
  let linksTransformedCount = 0;

  for (const link of links) {
    if (extractAttachments && isBinaryLink(link)) {
      const ext = extname(link.url).toLowerCase();
      const pureExt = ext.slice(1);
      const label = textOfLink(link, selectAll).trim();
      const stripped = texts.downloadPrefix && label.slice(0, texts.downloadPrefix.length) === texts.downloadPrefix
        ? label.slice(texts.downloadPrefix.length).trim()
        : label;
      const cleanName = stripped.trim() || `${texts.attachmentFallback}.${pureExt}`;
      const name = cleanName.endsWith(ext) ? cleanName : `${cleanName}${ext}`;
      attachments.push({ name, url: link.url, ext: pureExt });
      replacements.push(replacementOf(link, texts.attachmentBadge(name)));
    } else if (transformLink) {
      const transformed = transformLink(link.url, textOfLink(link, selectAll).trim());
      if (transformed) {
        replacements.push(replacementOf(link, transformed));
        linksTransformedCount++;
      }
    }
  }

  const replaced = applyReplacements(preprocessedText, replacements);

  const withAppendix = attachments.length > 0
    ? `${replaced}\n\n${texts.appendix(attachments)}`
    : replaced;

  let mermaidCount = 0;
  for (const node of codeNodes) {
    if (node.lang === "mermaid") mermaidCount++;
  }

  return {
    frontmatter,
    cleanContent: withAppendix.replace(COLLAPSE_NEWLINES_RE, "\n\n").trim(),
    attachments: Object.freeze(attachments),
    stats: {
      calloutsCount,
      tablesCount,
      mermaidCount,
      codeBlocksCount: codeNodes.length,
      attachmentsCount: attachments.length,
      linksTransformedCount,
    },
  };
}
