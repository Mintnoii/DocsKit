/** 双链目标的纯字符串归一，检索层与治理层共用，不持有拓扑状态 */

import { stripMarkdownExtension } from "../contracts/markdown";

/** 去掉双链锚点，保留以 # 结尾的特殊形态 */
export const stripAnchor = (target: string): string => {
  const clean = target.trim();
  const hashIdx = clean.indexOf("#");
  if (hashIdx === -1 || clean.endsWith("#.md") || clean.endsWith("#")) {
    return clean;
  }
  return clean.slice(0, hashIdx).trim();
};

/** 去掉双链的别名管道符 */
export const stripAlias = (target: string): string => {
  const pipeIdx = target.indexOf("|");
  return (pipeIdx === -1 ? target : target.slice(0, pipeIdx)).trim();
};

/** 锚点、别名与 .md 后缀一次收敛 */
export const normalizeWikilinkTarget = (target: string): string =>
  stripMarkdownExtension(stripAnchor(stripAlias(target)));
