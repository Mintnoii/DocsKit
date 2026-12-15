/** 声明句的证据覆盖校验与机械兜底，模型结论必须落在原文用词范围内 */

import { cleanTextForVector } from "../../../foundation/numeric";
import {
  resolveEvidenceOptions,
  type ClaimCoverageResult,
  type EvidenceOptions,
} from "./contracts";

const LATIN_TOKEN_RE = /[a-z][a-z0-9_]*[0-9]|[a-z0-9]+/g;
const FIRST_SENTENCE_RE = /^([^。！？\n]+[。！？])/;

/**
 * 将规范化文本切解为相邻 2-Gram 字符组集合，用于计算字符覆盖率
 */
const bigramSet = (normalized: string): Set<string> => {
  const set = new Set<string>();
  let prev = "";
  for (const ch of normalized) {
    if (prev) set.add(`${prev}${ch}`);
    prev = ch;
  }
  return set;
};

/** 字组覆盖率达标且拉丁词全命中才算原文撑得住结论 */
export const checkClaimCoverage = (
  claim: string,
  quote: string,
  options: EvidenceOptions = {}
): ClaimCoverageResult => {
  const resolved = resolveEvidenceOptions(options);
  const normalizedClaim = cleanTextForVector(claim);
  const normalizedQuote = cleanTextForVector(quote);

  // 结论句少于 2 字符无法构成有效断言，直接判定未覆盖
  if (normalizedClaim.length < 2) {
    return { coverage: 0, missingLatinTokens: [], passed: false };
  }

  const quoteGrams = bigramSet(normalizedQuote);
  const claimGrams = bigramSet(normalizedClaim);
  let coverage = 1;
  if (claimGrams.size > 0) {
    let hit = 0;
    for (const gram of claimGrams) {
      if (quoteGrams.has(gram)) hit++;
    }
    coverage = hit / claimGrams.size;
  }

  const loweredClaim = claim.toLowerCase();
  const seenTokens = new Set<string>();
  const missingLatinTokens: string[] = [];
  LATIN_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LATIN_TOKEN_RE.exec(loweredClaim)) !== null) {
    const token = match[0];
    if (token.length < resolved.minLatinTokenLength || seenTokens.has(token)) continue;
    seenTokens.add(token);
    if (!normalizedQuote.includes(token)) missingLatinTokens.push(token);
  }

  return {
    coverage,
    missingLatinTokens,
    passed: coverage >= resolved.minClaimCoverage && missingLatinTokens.length === 0,
  };
};

/**
 * 机械截取段落首句作为事实断言兜底：
 * 正则匹配 `^([^。！？\n]+[。！？])` 捕获第一个以句号/问号/感叹号结尾的完整单句，无句末标点时取整段，并截断至最大上限
 */
export const mechanicalClaim = (quote: string, options: EvidenceOptions = {}): string => {
  const resolved = resolveEvidenceOptions(options);
  // 提取首个以中文标点（。！？）结束的单句
  const matched = FIRST_SENTENCE_RE.exec(quote);
  const sentence = matched ? matched[1] : quote;
  return sentence.length <= resolved.maxClaimLength
    ? sentence
    : sentence.slice(0, resolved.maxClaimLength);
};
