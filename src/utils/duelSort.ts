export const MIN_DUEL_SONGS = 8;

export type DuelChoice = 'left' | 'right' | 'tie';

export type TieGroup<T> = T[];
export type SortedRun<T> = TieGroup<T>[];

export interface ActiveMerge<T> {
  leftRun: SortedRun<T>;
  rightRun: SortedRun<T>;
  leftIdx: number;
  rightIdx: number;
  merged: SortedRun<T>;
}

export interface DuelState<T> {
  initialCount: number;
  pendingRuns: SortedRun<T>[];
  completedRuns: SortedRun<T>[];
  activeMerge: ActiveMerge<T> | null;
  passIndex: number;
  totalPasses: number;
  comparisonsDone: number;
  finishedGroups: TieGroup<T>[] | null;
}

export interface DuelPair<T> {
  leftGroup: TieGroup<T>;
  rightGroup: TieGroup<T>;
  leftItem: T;
  rightItem: T;
}

export interface DuelProgress {
  stage: number;
  totalStages: number;
  targetGroupSize: number;
  comparisonsDone: number;
  estimatedTotal: number;
  percent: number;
  isFinished: boolean;
}

export interface RankedDuelEntry<T> {
  item: T;
  rank: number;
  groupIndex: number;
  isTied: boolean;
}

export function shuffleItems<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Expected number of comparisons to merge two sorted lists of lengths a and b
 * under uniform random ordering: a + b - a/(b+1) - b/(a+1).
 */
export function expectedMergeComparisons(a: number, b: number): number {
  if (a <= 0 || b <= 0) return 0;
  return a + b - a / (b + 1) - b / (a + 1);
}

/**
 * Estimates total comparisons for bottom-up merge sort on n items.
 */
export function estimateComparisonsForCount(n: number): number {
  if (n <= 1) return 0;
  let runLengths = Array.from({ length: n }, () => 1);
  let total = 0;
  while (runLengths.length > 1) {
    const next: number[] = [];
    for (let i = 0; i < runLengths.length; i += 2) {
      if (i + 1 < runLengths.length) {
        const a = runLengths[i];
        const b = runLengths[i + 1];
        total += expectedMergeComparisons(a, b);
        next.push(a + b);
      } else {
        next.push(runLengths[i]);
      }
    }
    runLengths = next;
  }
  return Math.max(1, Math.round(total));
}

function normalizeState<T>(draft: DuelState<T>): DuelState<T> {
  let pendingRuns = draft.pendingRuns;
  let completedRuns = draft.completedRuns;
  let activeMerge = draft.activeMerge;
  let passIndex = draft.passIndex;

  while (true) {
    if (activeMerge) {
      const { leftRun, rightRun, leftIdx, rightIdx, merged } = activeMerge;
      if (leftIdx < leftRun.length && rightIdx < rightRun.length) {
        return {
          ...draft,
          pendingRuns,
          completedRuns,
          activeMerge,
          passIndex,
          finishedGroups: null,
        };
      }
      const finalMerged: SortedRun<T> = [
        ...merged,
        ...leftRun.slice(leftIdx),
        ...rightRun.slice(rightIdx),
      ];
      completedRuns = [...completedRuns, finalMerged];
      activeMerge = null;
    }

    if (pendingRuns.length >= 2) {
      const [leftRun, rightRun, ...rest] = pendingRuns;
      pendingRuns = rest;
      activeMerge = {
        leftRun,
        rightRun,
        leftIdx: 0,
        rightIdx: 0,
        merged: [],
      };
      continue;
    }

    if (pendingRuns.length === 1) {
      completedRuns = [...completedRuns, pendingRuns[0]];
      pendingRuns = [];
    }

    if (completedRuns.length <= 1) {
      return {
        ...draft,
        pendingRuns: [],
        completedRuns: [],
        activeMerge: null,
        passIndex,
        finishedGroups: completedRuns[0] ?? [],
      };
    }

    pendingRuns = completedRuns;
    completedRuns = [];
    passIndex += 1;
  }
}

export function createDuelState<T>(
  items: readonly T[],
  options?: { shuffle?: boolean; rng?: () => number }
): DuelState<T> {
  const shouldShuffle = options?.shuffle ?? true;
  const ordered = shouldShuffle ? shuffleItems(items, options?.rng) : [...items];
  const initialCount = ordered.length;
  const totalPasses = initialCount <= 1 ? 1 : Math.ceil(Math.log2(initialCount));

  const base: DuelState<T> = {
    initialCount,
    pendingRuns: ordered.map((item) => [[item]]),
    completedRuns: [],
    activeMerge: null,
    passIndex: 0,
    totalPasses,
    comparisonsDone: 0,
    finishedGroups: initialCount <= 1 ? (initialCount === 1 ? [[ordered[0]]] : []) : null,
  };

  if (initialCount <= 1) return base;
  return normalizeState(base);
}

export function applyDuelChoice<T>(state: DuelState<T>, choice: DuelChoice): DuelState<T> {
  if (state.finishedGroups !== null || !state.activeMerge) {
    return state;
  }

  const { leftRun, rightRun, leftIdx, rightIdx, merged } = state.activeMerge;
  const leftGroup = leftRun[leftIdx];
  const rightGroup = rightRun[rightIdx];

  let nextActive: ActiveMerge<T>;
  if (choice === 'left') {
    nextActive = {
      leftRun,
      rightRun,
      leftIdx: leftIdx + 1,
      rightIdx,
      merged: [...merged, leftGroup],
    };
  } else if (choice === 'right') {
    nextActive = {
      leftRun,
      rightRun,
      leftIdx,
      rightIdx: rightIdx + 1,
      merged: [...merged, rightGroup],
    };
  } else {
    nextActive = {
      leftRun,
      rightRun,
      leftIdx: leftIdx + 1,
      rightIdx: rightIdx + 1,
      merged: [...merged, [...leftGroup, ...rightGroup]],
    };
  }

  return normalizeState({
    ...state,
    activeMerge: nextActive,
    comparisonsDone: state.comparisonsDone + 1,
  });
}

export function getCurrentDuelPair<T>(state: DuelState<T>): DuelPair<T> | null {
  if (state.finishedGroups !== null || !state.activeMerge) return null;
  const { leftRun, rightRun, leftIdx, rightIdx } = state.activeMerge;
  const leftGroup = leftRun[leftIdx];
  const rightGroup = rightRun[rightIdx];
  if (!leftGroup || !rightGroup || leftGroup.length === 0 || rightGroup.length === 0) {
    return null;
  }
  return {
    leftGroup,
    rightGroup,
    leftItem: leftGroup[0],
    rightItem: rightGroup[0],
  };
}

export function estimateRemainingComparisons<T>(state: DuelState<T>): number {
  if (state.finishedGroups !== null) return 0;

  let remaining = 0;
  const nextPassLengths: number[] = state.completedRuns.map((run) => run.length);

  if (state.activeMerge) {
    const { leftRun, rightRun, leftIdx, rightIdx, merged } = state.activeMerge;
    const remLeft = leftRun.length - leftIdx;
    const remRight = rightRun.length - rightIdx;
    remaining += expectedMergeComparisons(remLeft, remRight);
    nextPassLengths.push(merged.length + remLeft + remRight);
  }

  for (let i = 0; i < state.pendingRuns.length; i += 2) {
    if (i + 1 < state.pendingRuns.length) {
      const a = state.pendingRuns[i].length;
      const b = state.pendingRuns[i + 1].length;
      remaining += expectedMergeComparisons(a, b);
      nextPassLengths.push(a + b);
    } else {
      nextPassLengths.push(state.pendingRuns[i].length);
    }
  }

  let runLengths = nextPassLengths;
  while (runLengths.length > 1) {
    const next: number[] = [];
    for (let i = 0; i < runLengths.length; i += 2) {
      if (i + 1 < runLengths.length) {
        const a = runLengths[i];
        const b = runLengths[i + 1];
        remaining += expectedMergeComparisons(a, b);
        next.push(a + b);
      } else {
        next.push(runLengths[i]);
      }
    }
    runLengths = next;
  }

  return Math.max(0, Math.round(remaining));
}

export function getDuelProgress<T>(state: DuelState<T>): DuelProgress {
  const isFinished = state.finishedGroups !== null;
  const totalStages = state.totalPasses;
  const stage = Math.min(totalStages, state.passIndex + 1);
  const targetGroupSize = Math.min(state.initialCount, Math.pow(2, state.passIndex + 1));
  const remaining = isFinished ? 0 : estimateRemainingComparisons(state);
  const estimatedTotal = Math.max(state.comparisonsDone, state.comparisonsDone + remaining);
  const percent = isFinished
    ? 100
    : estimatedTotal <= 0
      ? 0
      : Math.min(99, Math.round((state.comparisonsDone / estimatedTotal) * 100));

  return {
    stage,
    totalStages,
    targetGroupSize,
    comparisonsDone: state.comparisonsDone,
    estimatedTotal,
    percent,
    isFinished,
  };
}

export function flattenRankedGroups<T>(groups: TieGroup<T>[]): RankedDuelEntry<T>[] {
  const result: RankedDuelEntry<T>[] = [];
  let rank = 1;
  groups.forEach((group, groupIndex) => {
    const isTied = group.length > 1;
    for (const item of group) {
      result.push({ item, rank, groupIndex, isTied });
    }
    rank += group.length;
  });
  return result;
}

export function computeProposedScores(
  entries: readonly { groupIndex: number }[],
  minScale: number,
  maxScale: number
): number[] {
  const lo = Math.min(minScale, maxScale);
  const hi = Math.max(minScale, maxScale);
  if (entries.length === 0) return [];
  const maxGroup = entries.reduce((acc, e) => Math.max(acc, e.groupIndex), 0);
  if (maxGroup === 0) {
    const mid = Math.round((lo + hi) / 2);
    return entries.map(() => mid);
  }
  return entries.map((e) => {
    const ratio = 1 - e.groupIndex / maxGroup;
    return Math.round(lo + ratio * (hi - lo));
  });
}
