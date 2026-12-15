import assert from "node:assert/strict";
import { POLICY } from "../../../contracts/policy";
import { sort } from "radash";

export interface BM25Doc {
  id: string;
  tokens: string[];
  length: number;
}

/** 可安全进行 JSON.stringify 导出的纯数据序列化索引结构体 */
export interface BM25SerializedIndex {
  readonly version: 1;
  readonly k1: number;
  readonly b: number;
  readonly avgdl: number;
  readonly docCount: number;
  readonly docs: readonly (readonly [string, BM25Doc])[];
  readonly invertedIndex: readonly (readonly [string, readonly (readonly [string, number])[]])[];
}

/** 匹配代码中的标识符/变量名/错误码，包含下划线、短横线与 $ 符 */
const CODE_WORD = /[a-zA-Z0-9_\-\$]+/g;

/** 匹配所有非中日韩统一表意文字（CJK），用于提纯纯中文字符流 */
const NON_CJK = /[^\u4e00-\u9fa5]/g;

/** 纯 TypeScript 轻量级 BM25 倒排检索器（驼峰拆解 + 中文 2-gram） */
export class BM25Engine {
  private readonly docs = new Map<string, BM25Doc>();
  private readonly invertedIndex = new Map<string, Map<string, number>>();
  private readonly idfCache = new Map<string, number>();
  private totalDocLength = 0;
  private avgdl = 0;
  private docCount = 0;

  constructor(
    private readonly k1: number = POLICY.sense.bm25K1,
    private readonly b: number = POLICY.sense.bm25B
  ) {}

  /** 文本分词器：代码按驼峰与分隔符拆解，中文按单字与相邻 2-gram 提取 */
  public tokenize(text: string): string[] {
    if (!text) return [];

    const codeTokens = (text.match(CODE_WORD) ?? []).flatMap((word) => {
      // 正则 `/([a-z])([A-Z])/g` 拆解小驼峰标识符（如 `parseMarkdown` → `parse Markdown`）并转小写
      const parts = word.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s_\-]+/);
      return [word.toLowerCase(), ...(parts.length > 1 ? parts.filter((part) => part.length > 1) : [])];
    });

    const chinese = text.replace(NON_CJK, "");
    const chars = [...chinese];
    return [
      ...codeTokens,
      ...chars.slice(0, -1).map((char, idx) => `${char}${chars[idx + 1]}`),
      ...(chars.length === 1 ? [chinese] : []),
    ];
  }

  /** 往倒排索引添加文档，计算词频并累加文档长度与倒排表 */
  public addDocument(id: string, text: string, titleWeightBoost = 1): void {
    const prev = this.docs.get(id);
    if (prev) {
      this.totalDocLength -= prev.length;
      for (const term of prev.tokens) {
        const posting = this.invertedIndex.get(term);
        if (!posting) continue;
        posting.delete(id);
        if (posting.size === 0) this.invertedIndex.delete(term);
      }
    }

    const tokens = this.tokenize(text);
    this.docs.set(id, { id, tokens, length: tokens.length });

    const termFreq = new Map<string, number>();
    for (const term of tokens) {
      termFreq.set(term, (termFreq.get(term) ?? 0) + titleWeightBoost);
    }
    for (const [term, freq] of termFreq) {
      let posting = this.invertedIndex.get(term);
      if (!posting) {
        posting = new Map<string, number>();
        this.invertedIndex.set(term, posting);
      }
      posting.set(id, freq);
    }

    this.totalDocLength += tokens.length;
    this.docCount = this.docs.size;
    this.avgdl = this.docCount > 0 ? this.totalDocLength / this.docCount : 0;
    this.idfCache.clear();
  }

  /** 基于文档词频倒排表计算逆文档频率 (IDF) 并缓存 */
  private getIDF(term: string): number {
    const cached = this.idfCache.get(term);
    if (cached !== undefined) return cached;

    const n = this.invertedIndex.get(term)?.size ?? 0;
    // 概率逆文档频率公式：`ln(1 + (N - n + 0.5) / (n + 0.5))`，下限平滑保底 0.1 防止高频停用词出现负权
    const idf = Math.max(0.1, Math.log(1 + (this.docCount - n + 0.5) / (n + 0.5)));
    this.idfCache.set(term, idf);
    return idf;
  }

  /** 执行 BM25 检索评分：累加命中 Token 的 IDF 权重并结合文档长度归一，按分数降序截取 */
  public search(query: string, limit: number = POLICY.sense.bm25Limit): Array<{ id: string; score: number }> {
    const scores = new Map<string, number>();
    const avgdl = this.avgdl || 1;
    for (const term of this.tokenize(query)) {
      const posting = this.invertedIndex.get(term);
      if (!posting) continue;

      const idf = this.getIDF(term);
      for (const [docId, freq] of posting) {
        const doc = this.docs.get(docId);
        assert(doc, "bm25_doc_missing");
        const denominator = freq + this.k1 * (1 - this.b + this.b * (doc.length / avgdl));
        const termScore = idf * ((freq * (this.k1 + 1)) / denominator);
        scores.set(docId, (scores.get(docId) ?? 0) + termScore);
      }
    }

    const ranked = Array.from(scores, ([id, score]) => ({ id, score }));
    return sort(ranked, (entry) => entry.score, true).slice(0, limit);
  }

  /**
   * 将当前倒排索引状态完整导出为 JSON-Safe 纯结构体，供落盘持久化
   */
  public exportIndex(): BM25SerializedIndex {
    return {
      version: 1,
      k1: this.k1,
      b: this.b,
      avgdl: this.avgdl,
      docCount: this.docCount,
      docs: [...this.docs.entries()],
      invertedIndex: [...this.invertedIndex.entries()].map(([term, postings]) => [
        term,
        [...postings.entries()],
      ]),
    };
  }

  /**
   * 从已导出的序列化结构体恢复当前引擎状态，清空瞬态缓存
   */
  public importIndex(serialized: BM25SerializedIndex): void {
    assert(serialized && serialized.version === 1, "invalid_bm25_serialized_version");
    this.docs.clear();
    this.invertedIndex.clear();
    this.idfCache.clear();

    let totalDocLength = 0;
    for (const [id, doc] of serialized.docs) {
      this.docs.set(id, doc);
      totalDocLength += doc.length;
    }
    for (const [term, postings] of serialized.invertedIndex) {
      this.invertedIndex.set(term, new Map(postings));
    }

    this.totalDocLength = totalDocLength;
    this.avgdl = serialized.avgdl;
    this.docCount = serialized.docCount;
  }

  /**
   * 静态工厂方法：从序列化索引数据瞬时重建完全等价的 BM25Engine 实例
   */
  public static fromIndex(serialized: BM25SerializedIndex): BM25Engine {
    const engine = new BM25Engine(serialized.k1, serialized.b);
    engine.importIndex(serialized);
    return engine;
  }
}
