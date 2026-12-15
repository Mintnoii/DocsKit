/**
 * DocsKit 公共数值与文本相似度底座
 *
 * 全项目唯一的字符级 N-gram 特征、余弦相似度、L2 归一化与 Bigram Dice 实现。
 * sense / patch / lint / late-chunking 一律消费此处，杜绝同名概念多套数值结果。
 */

const CLEAN_VECTOR_RE = /[\p{P}\p{S}\s]+/gu;

/**
 * 小写化并剥离标点、符号与空白
 * 正则 `/[\p{P}\p{S}\s]+/gu` 匹配所有 Unicode 标点符号 (\p{P})、数学/货币符号 (\p{S}) 以及空白符 (\s)
 */
export const cleanTextForVector = (text: string): string =>
  text.toLowerCase().replace(CLEAN_VECTOR_RE, "");

export interface NgramProfile {
  readonly weights: ReadonlyMap<string, number>;
  readonly normSq: number;
}

export interface BigramProfile {
  readonly clean: string;
  readonly bigrams: ReadonlyMap<string, number>;
}

const buildNgramWeightsFromClean = (clean: string): Map<string, number> => {
  const weights = new Map<string, number>();
  let prev = "";
  for (const ch of clean) {
    weights.set(ch, (weights.get(ch) ?? 0) + 1);
    if (prev) {
      const bg = `${prev}${ch}`;
      weights.set(bg, (weights.get(bg) ?? 0) + 2);
    }
    prev = ch;
  }
  return weights;
};

const buildNgramProfileFromClean = (clean: string): NgramProfile => {
  if (!clean) return { weights: new Map(), normSq: 0 };
  const weights = buildNgramWeightsFromClean(clean);
  let normSq = 0;
  for (const weight of weights.values()) {
    normSq += weight * weight;
  }
  return { weights, normSq };
};

/** 预计算单段文本的 1-gram + 2-gram 加权特征画像，供多对比较复用 */
export const buildNgramProfile = (text: string): NgramProfile =>
  buildNgramProfileFromClean(cleanTextForVector(text));

/** 两个 N-gram 画像间的稀疏余弦相似度 */
export const computeNgramProfileSimilarity = (a: NgramProfile, b: NgramProfile): number => {
  if (a.normSq === 0 || b.normSq === 0) return 0;
  const [small, large] = a.weights.size <= b.weights.size ? [a.weights, b.weights] : [b.weights, a.weights];
  let dot = 0;
  for (const [gram, weight] of small) {
    const other = large.get(gram);
    if (other !== undefined) dot += weight * other;
  }
  const denominator = Math.sqrt(a.normSq) * Math.sqrt(b.normSq);
  return denominator === 0 ? 0 : dot / denominator;
};

/** 面向查询词表的文档投影 N-gram 余弦相似度（与单查询构建词表再稠密余弦严格等价） */
export const computeQueryProjectedNgramSimilarity = (
  queryProfile: NgramProfile,
  rawDocText: string
): number => {
  if (queryProfile.normSq === 0) return 0;
  const cleanDoc = cleanTextForVector(rawDocText);
  if (!cleanDoc) return 0;

  const docWeights = new Map<string, number>();
  let prev = "";
  let prevInQuery = false;
  for (const ch of cleanDoc) {
    const chInQuery = queryProfile.weights.has(ch);
    if (chInQuery) {
      docWeights.set(ch, (docWeights.get(ch) ?? 0) + 1);
      if (prevInQuery) {
        const bg = `${prev}${ch}`;
        if (queryProfile.weights.has(bg)) {
          docWeights.set(bg, (docWeights.get(bg) ?? 0) + 2);
        }
      }
    }
    prev = ch;
    prevInQuery = chInQuery;
  }

  if (docWeights.size === 0) return 0;
  let dot = 0;
  let normDoc = 0;
  for (const [gram, weight] of docWeights) {
    normDoc += weight * weight;
    dot += (queryProfile.weights.get(gram) ?? 0) * weight;
  }
  const denominator = Math.sqrt(queryProfile.normSq) * Math.sqrt(normDoc);
  return denominator === 0 ? 0 : dot / denominator;
};

/** 由语料构建 1-gram + 2-gram 词表，返回 gram -> 向量下标 */
export const buildNgramVocabulary = (texts: readonly string[]): Map<string, number> => {
  const vocab = new Map<string, number>();
  for (const text of texts) {
    const clean = cleanTextForVector(text);
    let prev = "";
    for (const ch of clean) {
      if (!vocab.has(ch)) vocab.set(ch, vocab.size);
      if (prev) {
        const bg = `${prev}${ch}`;
        if (!vocab.has(bg)) vocab.set(bg, vocab.size);
      }
      prev = ch;
    }
  }
  return vocab;
};

/** 生成字符级加权特征向量（1-gram 权重 1，2-gram 权重 2），维度对齐词表 */
export const textToNgramVector = (
  text: string,
  vocabulary: ReadonlyMap<string, number>
): number[] => {
  const weights = buildNgramWeightsFromClean(cleanTextForVector(text));
  const vec = new Array<number>(vocabulary.size);
  let idx = 0;
  for (const gram of vocabulary.keys()) {
    vec[idx++] = weights.get(gram) ?? 0;
  }
  return vec;
};

/** 稠密向量余弦相似度（维度不一致或零向量返回 0） */
export const cosineSimilarityVectors = (vecA: readonly number[], vecB: readonly number[]): number => {
  const len = vecA.length;
  if (len !== vecB.length || len === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
};

/** 直接计算两段文本的字符级 N-gram 余弦相似度 */
export const computeTextNgramSimilarity = (a: string, b: string): number => {
  const cleanA = cleanTextForVector(a);
  if (!cleanA) return 0;
  const cleanB = cleanTextForVector(b);
  if (!cleanB) return 0;

  return computeNgramProfileSimilarity(
    buildNgramProfileFromClean(cleanA),
    buildNgramProfileFromClean(cleanB)
  );
};

/** 去重门禁侧的历史别名，与 computeTextNgramSimilarity 同源同值 */
export const computeNgramSimilarity = computeTextNgramSimilarity;

const bigramsFromClean = (clean: string): Map<string, number> => {
  const map = new Map<string, number>();
  let prev = "";
  for (const ch of clean) {
    if (prev) {
      const gram = `${prev}${ch}`;
      map.set(gram, (map.get(gram) ?? 0) + 1);
    }
    prev = ch;
  }
  return map;
};

const computeBigramDiceFromMaps = (
  cleanA: string,
  mapA: ReadonlyMap<string, number>,
  cleanB: string,
  mapB: ReadonlyMap<string, number>
): number => {
  const [small, large] = mapA.size <= mapB.size ? [mapA, mapB] : [mapB, mapA];
  let intersection = 0;
  for (const [gram, count] of small) {
    const other = large.get(gram);
    if (other !== undefined) {
      intersection += count < other ? count : other;
    }
  }
  const total = cleanA.length - 1 + (cleanB.length - 1);
  return total > 0 ? (2 * intersection) / total : 0;
};

/** 预计算 2-gram 画像，供全库两两比对复用 */
export const buildBigramProfile = (text: string): BigramProfile => {
  const clean = cleanTextForVector(text);
  return {
    clean,
    bigrams: clean.length < 2 ? new Map() : bigramsFromClean(clean),
  };
};

/** 基于预计算 2-gram 画像的 Dice 系数 */
export const computeBigramProfileDice = (a: BigramProfile, b: BigramProfile): number => {
  const { clean: cleanA, bigrams: mapA } = a;
  const { clean: cleanB, bigrams: mapB } = b;

  if (!cleanA && !cleanB) return 1;
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 1;
  if (cleanA.length < 2 || cleanB.length < 2) return 0;

  return computeBigramDiceFromMaps(cleanA, mapA, cleanB, mapB);
};

/** 2-gram Dice 系数（用于卡片标题冗余对排查） */
export const computeBigramDiceSimilarity = (textA: string, textB: string): number => {
  const cleanA = cleanTextForVector(textA);
  const cleanB = cleanTextForVector(textB);

  if (!cleanA && !cleanB) return 1;
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 1;
  if (cleanA.length < 2 || cleanB.length < 2) return 0;

  return computeBigramDiceFromMaps(
    cleanA,
    bigramsFromClean(cleanA),
    cleanB,
    bigramsFromClean(cleanB)
  );
};

/** L2 范数归一化（已归一化向量点积即余弦） */
export const normalizeVector = (vec: readonly number[]): number[] => {
  const len = vec.length;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const v = vec[i];
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq) || 1e-12;
  const out = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
};

/** 向量点积（缺位按 0 处理） */
export const dotProduct = (vecA: readonly number[], vecB: readonly number[]): number => {
  const len = Math.min(vecA.length, vecB.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += vecA[i] * vecB[i];
  }
  return sum;
};

/** 已归一化向量的点积，保留代谢分析侧的原有命名 */
export const computeNormalizedDotProduct = dotProduct;
