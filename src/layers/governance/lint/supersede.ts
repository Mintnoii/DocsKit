/** 演化链与裁决态判定，输入输出都是普通数据，零文件访问 */

import { basename, extname } from "pathe";

export interface SupersedeCard {
  readonly stem: string;
  readonly title: string;
  readonly status: string;
  readonly conflict: string;
  readonly supersededBy: string | null;
}

export interface ConflictRecordLike {
  readonly id: string;
  readonly status: "open" | "resolved";
  readonly existingPath: string;
  readonly candidatePath: string | null;
  readonly decision?: "keep" | "supersede" | null;
}

export type SupersedeIssueKind =
  | "missing_conflict_record"
  | "missing_superseded_by"
  | "dangling_superseded_by"
  | "missing_card"
  | "resolution_mismatch";

export interface SupersedeIssue {
  readonly kind: SupersedeIssueKind;
  readonly cardPath: string;
  readonly title: string;
  readonly detail: string;
}

export interface SupersedeAuditReport {
  readonly openConflicts: number;
  readonly resolvedConflicts: number;
  readonly deprecatedCards: number;
  readonly issues: readonly SupersedeIssue[];
}

const stemOf = (path: string): string => basename(path, extname(path));

const makeIssue = (
  kind: SupersedeIssueKind,
  cardPath: string,
  title: string,
  detail: string
): SupersedeIssue => ({ kind, cardPath, title, detail });

/** 五类违规逐项判定，调用方负责读盘与台账加载 */
export const auditSupersedeChain = (
  cards: readonly SupersedeCard[],
  conflicts: readonly ConflictRecordLike[]
): SupersedeAuditReport => {
  const cardMap = new Map<string, SupersedeCard>();
  for (const card of cards) {
    if (!cardMap.has(card.stem)) cardMap.set(card.stem, card);
  }

  let openConflicts = 0;
  let resolvedConflicts = 0;
  const openRecordStems = new Set<string>();
  const recordIssues: SupersedeIssue[] = [];

  for (const record of conflicts) {
    const existingStem = stemOf(record.existingPath);
    const candidateStem = record.candidatePath === null ? "" : stemOf(record.candidatePath);

    if (record.status === "open") {
      openConflicts++;
      openRecordStems.add(existingStem);
      if (candidateStem) openRecordStems.add(candidateStem);
    } else if (record.status === "resolved") {
      resolvedConflicts++;
    }

    if (!cardMap.has(existingStem)) {
      recordIssues.push(makeIssue("missing_card", existingStem, existingStem, `${record.id}:existing`));
    }
    if (candidateStem && !cardMap.has(candidateStem)) {
      recordIssues.push(makeIssue("missing_card", candidateStem, candidateStem, `${record.id}:candidate`));
    }

    if (record.status === "resolved" && record.decision) {
      const keepStem = record.decision === "keep" ? existingStem : candidateStem;
      const keepCard = cardMap.get(keepStem);
      if (keepCard && keepCard.conflict !== "resolved") {
        recordIssues.push(
          makeIssue("resolution_mismatch", keepStem, keepCard.title, `${record.id}:${record.decision}:${keepCard.conflict}`)
        );
      }
    }
  }

  let deprecatedCards = 0;
  const missingRecords: SupersedeIssue[] = [];
  const deprecatedIssues: SupersedeIssue[] = [];

  for (const card of cards) {
    if (card.conflict === "open" && !openRecordStems.has(card.stem)) {
      missingRecords.push(makeIssue("missing_conflict_record", card.stem, card.title, card.stem));
    }
    if (card.status === "deprecated") {
      deprecatedCards++;
      if (!card.supersededBy) {
        deprecatedIssues.push(makeIssue("missing_superseded_by", card.stem, card.title, card.stem));
      } else if (!cardMap.has(stemOf(card.supersededBy))) {
        deprecatedIssues.push(makeIssue("dangling_superseded_by", card.stem, card.title, card.supersededBy));
      }
    }
  }

  return {
    openConflicts,
    resolvedConflicts,
    deprecatedCards,
    issues: [...missingRecords, ...deprecatedIssues, ...recordIssues],
  };
};
