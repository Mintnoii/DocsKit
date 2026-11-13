/**
 * 章节切分策略契约层：只定义纯语法规则，不持有任何业务语义。
 * 预设实例由 src/presets/section-policies.ts 显式注入。
 */

export interface SectionPolicy {
  /** 作为独立章节边界的标题层级 */
  readonly headingLevels: readonly (2 | 3 | 4)[];
  /** 首个标题前内容的归属方式，leading 为空 heading，named 用 texts.introTitle */
  readonly introNaming: "leading" | "named";
  /** 未改章节的 content 是否取原始切片而不 trim 重渲染 */
  readonly preserveRawText: boolean;
  /** 是否启用反引号 API 签名消失检测 */
  readonly detectRemovedApis: boolean;
}

/** 与历史行为逐字等价的中性默认，引擎与预设共享同一份实例 */
export const DEFAULT_SECTION_POLICY: SectionPolicy = Object.freeze({
  headingLevels: Object.freeze([2, 3] as const),
  introNaming: "named",
  preserveRawText: false,
  detectRemovedApis: true,
});
