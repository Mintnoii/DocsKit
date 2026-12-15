import { basename, normalize } from "pathe";
import { POLICY } from "../../../contracts/policy";
import { normalizeWikilinkTarget } from "../../../foundation/wikilink";

export interface CardOutlinkNode {
  readonly filePath: string;
  readonly stem?: string;
  /**
   * 关系层（如 Frontmatter.relations）声明的目标链接
   */
  readonly relationLinks?: readonly string[];
  /**
   * 正文实际提及的双链（如从 markdown body 中提取的 [[target]]）
   */
  readonly bodyWikilinks?: readonly string[];
  /**
   * 全部合并后的出链（若调用方已事先做好合并，可直接传 outboundLinks）
   */
  readonly outboundLinks?: readonly string[];
}

export interface CardOutlinkDensityIssue {
  readonly filePath: string;
  readonly totalOutlinks: number;
  readonly threshold: number;
  readonly isOverloaded: boolean;
  /**
   * 关系层已声明但正文中零提及/无实质支撑的悬空目标
   */
  readonly unsupportedTargets: readonly string[];
}

/**
 * 提取归一化 stem 键，剥离别名、锚点与多余扩展名
 */
const normalizeStemKey = (target: string): string => {
  const unwrapped = target.trim().replace(/^\[\[|\]\]$/g, "");
  const clean = normalizeWikilinkTarget(unwrapped);
  return basename(clean).replace(/\.md$/i, "").toLowerCase();
};

/**
 * 概念卡出链密度与正文支撑对账巡检（纯函数，零文件访问）
 *
 * 核心检查项：
 * 1. 唯一出链总数是否超过健康度上限（默认 8 条）；
 * 2. 关系层（relations）声明的目标是否在正文中有支撑；
 *    若关系层有出链但正文完全未提及，标记为悬空弱关联（unsupportedTargets）。
 */
export const auditCardOutlinkDensity = (
  nodes: readonly CardOutlinkNode[],
  options?: { readonly maxOutlinks?: number }
): readonly CardOutlinkDensityIssue[] => {
  const threshold = options?.maxOutlinks ?? POLICY.lint.maxOutlinks;
  const issues: CardOutlinkDensityIssue[] = [];

  for (const node of nodes) {
    const bodyTargetSet = new Set<string>();
    const allOutlinks = new Set<string>();
    const unsupportedSet = new Set<string>();

    for (const link of node.bodyWikilinks ?? []) {
      const key = normalizeStemKey(link);
      if (key) {
        bodyTargetSet.add(key);
        allOutlinks.add(key);
      }
    }

    for (const link of node.outboundLinks ?? []) {
      const key = normalizeStemKey(link);
      if (key) allOutlinks.add(key);
    }

    for (const link of node.relationLinks ?? []) {
      const key = normalizeStemKey(link);
      if (!key) continue;
      allOutlinks.add(key);
      if (!bodyTargetSet.has(key)) unsupportedSet.add(key);
    }

    const isOverloaded = allOutlinks.size > threshold;
    if (!isOverloaded && unsupportedSet.size === 0) continue;

    issues.push({
      filePath: normalize(node.filePath),
      totalOutlinks: allOutlinks.size,
      threshold,
      isOverloaded,
      unsupportedTargets: [...unsupportedSet],
    });
  }

  return issues;
};
