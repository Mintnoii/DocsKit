import { basename, normalize } from "pathe";
import { sift, unique } from "radash";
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

  return sift(
    nodes.map((node) => {
      const bodyTargetSet = new Set(
        (node.bodyWikilinks ?? []).map(normalizeStemKey).filter(Boolean)
      );

      const relationTargets = (node.relationLinks ?? []).map(normalizeStemKey).filter(Boolean);

      // 全部去重后的唯一有效出链
      const allOutlinks = unique(
        sift([
          ...(node.outboundLinks ?? []).map(normalizeStemKey),
          ...relationTargets,
          ...Array.from(bodyTargetSet),
        ])
      );

      // 关系层有、但正文未支撑的目标
      const unsupportedTargets = unique(
        relationTargets.filter((rel) => !bodyTargetSet.has(rel))
      );

      const isOverloaded = allOutlinks.length > threshold;

      if (!isOverloaded && unsupportedTargets.length === 0) {
        return null;
      }

      return {
        filePath: normalize(node.filePath),
        totalOutlinks: allOutlinks.length,
        threshold,
        isOverloaded,
        unsupportedTargets,
      };
    })
  );
};
