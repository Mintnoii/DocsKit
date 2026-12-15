import { createRequire } from "node:module";

export interface MdastDeps {
  readonly fromMarkdown: typeof import("mdast-util-from-markdown").fromMarkdown;
  readonly gfmFromMarkdown: typeof import("mdast-util-gfm").gfmFromMarkdown;
  readonly gfm: typeof import("micromark-extension-gfm").gfm;
  readonly selectAll: typeof import("unist-util-select").selectAll;
}

const MDAST_CACHE = new Map<string, MdastDeps>();

/** 惰性加载 MDAST 解析与查询依赖，避免模块导入期触发重型解析器求值 */
export const mdastDeps = (): MdastDeps => {
  const hit = MDAST_CACHE.get("mdast");
  if (hit) return hit;
  const req = createRequire(import.meta.url);
  const loaded: MdastDeps = {
    fromMarkdown: req("mdast-util-from-markdown").fromMarkdown,
    gfmFromMarkdown: req("mdast-util-gfm").gfmFromMarkdown,
    gfm: req("micromark-extension-gfm").gfm,
    selectAll: req("unist-util-select").selectAll,
  };
  MDAST_CACHE.set("mdast", loaded);
  return loaded;
};
