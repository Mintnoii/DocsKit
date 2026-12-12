import { normalize } from "pathe";
import { sift } from "radash";

export interface PendingGroup {
  readonly group: string;
  readonly count: number;
}

export interface GroupPendingOptions {
  /**
   * 需跳过的物理前缀目录，缺省自动识别并剔除 "_raw"
   */
  readonly baseDir?: string;
  /**
   * 需按二级目录聚类的特定父级目录名（如 ["douyin"]）
   */
  readonly subGroupDirs?: readonly string[];
}

/**
 * 待炼化素材按文件夹/业务模块聚合统计（纯函数，零副作用）。
 * 规则：
 * - 默认剥离 "_raw" 等基础前缀目录；
 * - 普通目录按第一级聚类（如 "articles"）；
 * - `subGroupDirs` 中的目录按二级目录归集（如 "douyin/AI存档"、"douyin/authors"）；
 * - 结果按素材数量降序排序，数量相同时按组名升序稳定排序。
 */
export const groupPendingPaths = (
  pendingPaths: readonly string[],
  options: GroupPendingOptions = {}
): readonly PendingGroup[] => {
  const baseDir = options.baseDir ?? "_raw";
  const subGroupDirs = new Set(options.subGroupDirs ?? ["douyin"]);
  const counter = new Map<string, number>();

  for (const rawPath of pendingPaths) {
    const parts = normalize(rawPath).split("/").filter(Boolean);
    const startIdx = parts[0] === baseDir ? 1 : 0;
    const top = parts[startIdx] || "other";
    const sub = parts[startIdx + 1] || "";
    const key = subGroupDirs.has(top) && sub ? `${top}/${sub}` : top;
    counter.set(key, (counter.get(key) ?? 0) + 1);
  }

  return Array.from(counter.entries())
    .map(([group, count]) => ({ group, count }))
    .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group, "zh-CN"));
};

export interface PendingFilter {
  /** 分类/目录名，按路径前缀过滤 */
  readonly category?: string;
  /** 路径大小写不敏感子串，可命中文名或目录名 */
  readonly keyword?: string;
  /** 物理底座根目录前缀，默认 "_raw" */
  readonly baseDir?: string;
}

/**
 * 对待炼化队列做分类与关键词交集过滤（纯函数，零副作用）。
 * 两个条件同时给出时取交集；均未给出时原样返回。
 */
export const filterPendingPaths = (
  pendingPaths: readonly string[],
  filter: PendingFilter = {}
): readonly string[] => {
  const { category, keyword, baseDir = "_raw" } = filter;
  if (!category && !keyword) return pendingPaths;

  const categoryPrefix = category
    ? normalize(`${baseDir}/${category.trim()}`).replace(/\/+$/, "") + "/"
    : "";
  const needle = keyword?.trim().toLowerCase() ?? "";

  return sift(
    pendingPaths.map((p) => {
      const norm = normalize(p);
      const categoryHit = !categoryPrefix || norm.startsWith(categoryPrefix);
      const keywordHit = !needle || norm.toLowerCase().includes(needle);
      return categoryHit && keywordHit ? p : null;
    })
  );
};
