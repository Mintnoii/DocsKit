/**
 * 章节切分预设：按能力语义命名，不出现业务项目名。
 * 中文文案继续由 zh-cn.ts 的 SectionTexts 承载，两份契约正交。
 */

import { DEFAULT_SECTION_POLICY, type SectionPolicy } from "../contracts/section-policy";

/** 长文档版本迭代：H2 与 H3 独立成节，引言命名，启用 API 废弃检测 */
export const VERSIONED_DOC_SECTIONS: SectionPolicy = DEFAULT_SECTION_POLICY;

/** 原子概念卡：只切 H2，引言归 leading，保留原始切片，不做 API 废弃检测 */
export const ATOMIC_CARD_SECTIONS: SectionPolicy = Object.freeze({
  headingLevels: Object.freeze([2] as const),
  introNaming: "leading",
  preserveRawText: true,
  detectRemovedApis: false,
});
