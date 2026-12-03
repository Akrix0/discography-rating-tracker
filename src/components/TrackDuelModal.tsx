import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Disc3,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  SlidersHorizontal,
  Swords,
  Undo2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';
import type { Song } from '../types';
import {
  MIN_DUEL_SONGS,
  applyDuelChoice,
  computeProposedScores,
  createDuelState,
  estimateComparisonsForCount,
  flattenRankedGroups,
  getCurrentDuelPair,
  getDuelProgress,
  shuffleItems,
  type DuelChoice,
  type DuelState,
  type RankedDuelEntry,
} from '../utils/duelSort';
import { Tooltip } from './Tooltip';

export interface TrackDuelModalProps {
  title: string;
  songs: Song[];
  mode?: 'rate' | 'reorder';
  lockedRating?: number;
  autoStartIfSmall?: boolean;
  onClose: () => void;
  onApplied: () => void;
}

type ModalPhase = 'setup' | 'duel' | 'results';
type SampleStrategy = 'random' | 'top';

function recomputeManualOrder(items: RankedDuelEntry<Song>[]): RankedDuelEntry<Song>[] {
  return items.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    groupIndex: idx,
    isTied: false,
  }));
}

export function TrackDuelModal({
  title,
  songs,
  mode = 'rate',
  lockedRating,
  autoStartIfSmall = false,
  onClose,
  onApplied,
}: TrackDuelModalProps) {
  const { t } = usePreferences();
  const { currentTrack, isPlaying, playSong } = usePlayer();

  const shouldAutoStart = autoStartIfSmall && songs.length >= MIN_DUEL_SONGS && songs.length <= 20;

  const [phase, setPhase] = useState<ModalPhase>(() => (shouldAutoStart ? 'duel' : 'setup'));
  const [selectedSize, setSelectedSize] = useState<number>(() => {
    if (songs.length <= 16) return songs.length;
    if (mode === 'reorder') return Math.min(songs.length, 32);
    return songs.length <= 24 ? songs.length : 16;
  });
  const [sampleStrategy, setSampleStrategy] = useState<SampleStrategy>('random');

  const [history, setHistory] = useState<DuelState<Song>[]>(() =>
    shouldAutoStart ? [createDuelState(songs, { shuffle: true })] : []
  );
  const [draftEntries, setDraftEntries] = useState<RankedDuelEntry<Song>[]>([]);

  const [minScale, setMinScale] = useState(60);
  const [maxScale, setMaxScale] = useState(100);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const clampedSize = Math.max(MIN_DUEL_SONGS, Math.min(songs.length, selectedSize));
  const currentState = history.length > 0 ? history[history.length - 1] : null;
  const currentPair = currentState ? getCurrentDuelPair(currentState) : null;
  const progress = currentState ? getDuelProgress(currentState) : null;

  const startDuel = useCallback(() => {
    if (songs.length < MIN_DUEL_SONGS) return;
    const pool =
      clampedSize < songs.length
        ? sampleStrategy === 'random'
          ? shuffleItems(songs).slice(0, clampedSize)
          : songs.slice(0, clampedSize)
        : songs;
    const initial = createDuelState(pool, { shuffle: true });
    setHistory([initial]);
    setDraftEntries([]);
    setSaveError(null);
    setPhase('duel');
  }, [songs, clampedSize, sampleStrategy]);

  const handleChoice = useCallback(
    (choice: DuelChoice) => {
      if (phase !== 'duel' || !currentState) return;
      const next = applyDuelChoice(currentState, choice);
      setHistory((prev) => [...prev, next]);
      if (next.finishedGroups !== null) {
        setDraftEntries(flattenRankedGroups(next.finishedGroups));
        setPhase('results');
      }
    },
    [phase, currentState]
  );

  const handleUndo = useCallback(() => {
    if (history.length <= 1) return;
    setHistory((prev) => prev.slice(0, -1));
    setPhase('duel');
    setSaveError(null);
  }, [history.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (isInput || phase !== 'duel') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleChoice('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleChoice('right');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleChoice('tie');
      } else if (e.key === 'Backspace') {
        if (history.length > 1) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, handleChoice, handleUndo, history.length, onClose]);

  const proposedScores = useMemo(
    () => computeProposedScores(draftEntries, minScale, maxScale),
    [draftEntries, minScale, maxScale]
  );

  const moveDraftItem = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= draftEntries.length) return;
    setDraftEntries((prev) => {
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[nextIdx];
      copy[nextIdx] = tmp;
      return recomputeManualOrder(copy);
    });
  };

  const handleApply = async () => {
    if (draftEntries.length === 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (mode === 'reorder' && lockedRating !== undefined) {
        await api.reorderSongsByRating(
          lockedRating,
          draftEntries.map((entry) => entry.item.id)
        );
      } else {
        const payload = draftEntries.map((entry, idx) => ({
          songId: entry.item.id,
          rating: proposedScores[idx] ?? 80,
          rankOrder: idx + 1,
        }));
        const BATCH_SIZE = 50;
        for (let i = 0; i < payload.length; i += BATCH_SIZE) {
          await api.bulkSaveSongRatings(payload.slice(i, i + BATCH_SIZE), 'Track Duel');
        }
      }
      onApplied();
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save results');
    } finally {
      setSaving(false);
    }
  };

  if (songs.length < MIN_DUEL_SONGS) {
    return null;
  }

  const setupEstComparisons = estimateComparisonsForCount(clampedSize);
  const setupStages = Math.max(1, Math.ceil(Math.log2(clampedSize)));
  const sizePresets: { label: string; value: number }[] = [];
  if (songs.length > 16) {
    sizePresets.push({ label: '16', value: 16 });
  }
  if (songs.length > 32) {
    sizePresets.push({ label: '32', value: 32 });
  }
  sizePresets.push({ label: t.duelSetupAllOption(songs.length), value: songs.length });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl bg-[#13151c] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#d95d4e]/15 border border-[#d95d4e]/35 flex items-center justify-center shrink-0">
              <Swords className="w-4 h-4 text-[#e09f5a]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                  {t.duelModalTitle(title)}
                </h2>
                <Tooltip content={t.duelAlgoTooltip} position="bottom" align="start">
                  <button
                    type="button"
                    aria-label={t.duelAlgoTooltip}
                    className="text-[#9ca3af] hover:text-[#e09f5a] transition-colors shrink-0 cursor-help"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
              <p className="text-[11px] text-[#9ca3af] font-mono-num truncate">
                {phase === 'setup'
                  ? t.duelSetupTitle
                  : phase === 'results'
                    ? mode === 'reorder' && lockedRating !== undefined
                      ? t.duelDraftReorderSubtitle(lockedRating)
                      : t.duelDraftSubtitle
                    : progress
                      ? t.duelStageLabel(progress.stage, progress.totalStages, progress.targetGroupSize)
                      : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.duelCancelBtn}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {phase === 'setup' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#0b0c10]/70 border border-white/[0.08] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-sm font-bold text-[#f3efe6]">
                    {t.duelSetupPoolSummary(clampedSize, songs.length)}
                  </span>
                  <span className="text-xs font-mono-num text-[#e09f5a]">
                    {t.duelSetupEstComparisons(setupEstComparisons, setupStages)}
                  </span>
                </div>
                {mode === 'reorder' && lockedRating !== undefined && (
                  <p className="text-xs text-[#5fb38e] leading-relaxed">
                    {t.duelSetupReorderNote(lockedRating)}
                  </p>
                )}
              </div>

              {songs.length > 16 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#d1d5db]">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#e09f5a]" />
                    <span>{t.duelSetupSizeLabel}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {sizePresets.map((preset) => {
                      const active = clampedSize === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setSelectedSize(preset.value)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#e09f5a] text-[#0b0c10] border-[#e09f5a]'
                              : 'bg-[#0b0c10]/70 text-[#d1d5db] border-white/10 hover:border-white/25'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#9ca3af] ml-auto">
                      <span>{t.duelSetupCustomLabel}:</span>
                      <input
                        type="number"
                        min={MIN_DUEL_SONGS}
                        max={songs.length}
                        value={clampedSize}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (!Number.isNaN(parsed)) {
                            setSelectedSize(parsed);
                          }
                        }}
                        className="w-16 h-8 px-2 rounded-lg bg-[#0b0c10] border border-white/15 text-center font-mono-num text-[#f3efe6]"
                      />
                    </label>
                  </div>

                  {clampedSize < songs.length && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-[#9ca3af]">{t.duelSetupSamplingLabel}:</span>
                      <div className="inline-flex rounded-xl bg-[#0b0c10]/80 p-0.5 border border-white/10">
                        {(
                          [
                            { id: 'random', label: t.duelSetupSampleRandom },
                            { id: 'top', label: t.duelSetupSampleTop },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSampleStrategy(opt.id)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              sampleStrategy === opt.id
                                ? 'bg-[#e09f5a] text-[#0b0c10]'
                                : 'text-[#9ca3af] hover:text-[#f3efe6]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {phase === 'duel' && currentPair && progress && currentState && (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#9ca3af]">
                  <span>
                    {t.duelProgressStats(
                      progress.comparisonsDone,
                      progress.estimatedTotal,
                      currentState.initialCount
                    )}
                  </span>
                  <span className="text-[#e09f5a] font-bold">{progress.percent}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#e09f5a] transition-all duration-300"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {(
                  [
                    {
                      choice: 'left' as const,
                      song: currentPair.leftItem,
                      groupLen: currentPair.leftGroup.length,
                      sideLabel: '← A',
                    },
                    {
                      choice: 'right' as const,
                      song: currentPair.rightItem,
                      groupLen: currentPair.rightGroup.length,
                      sideLabel: 'B →',
                    },
                  ] as const
                ).map(({ choice, song, groupLen, sideLabel }) => {
                  const playingThis = currentTrack?.id === song.id && isPlaying;
                  return (
                    <div
                      key={`${choice}-${song.id}`}
                      className="rounded-2xl bg-[#0b0c10]/80 border border-white/10 p-4 flex flex-col justify-between gap-4 hover:border-[#e09f5a]/50 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-mono-num text-[#6b7280]">
                              {sideLabel}
                            </span>
                            {groupLen > 1 && (
                              <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded-md bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30">
                                {t.duelTieGroupBadge(groupLen - 1)}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void playSong(song)}
                            className="w-9 h-9 rounded-full bg-[#e09f5a]/20 hover:bg-[#e09f5a] text-[#e09f5a] hover:text-[#0b0c10] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            aria-label={`Play ${song.title}`}
                          >
                            {playingThis ? (
                              <Pause className="w-4 h-4 fill-current" />
                            ) : (
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            )}
                          </button>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                            {song.cover_url ? (
                              <img
                                src={song.cover_url}
                                alt={song.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Disc3 className="w-6 h-6 text-[#e09f5a]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-[#f3efe6] line-clamp-2">
                              {song.title}
                            </div>
                            <div className="text-xs text-[#9ca3af] truncate">{song.artist_name}</div>
                            {song.rating !== null && song.rating !== undefined && (
                              <div className="mt-1 inline-flex items-center text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ca3af]">
                                {song.rating}/100
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleChoice(choice)}
                        className="w-full h-10 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                      >
                        {t.duelPickTrack}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={history.length <= 1}
                    onClick={handleUndo}
                    className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-xs font-medium text-[#d1d5db] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>{t.duelUndoBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChoice('tie')}
                    className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-medium text-[#d1d5db] cursor-pointer"
                  >
                    {t.duelTieBtn}
                  </button>
                </div>
                <span className="hidden sm:inline text-[11px] text-[#6b7280] font-mono-num">
                  {t.duelKeysHint}
                </span>
              </div>
            </>
          )}

          {phase === 'results' && (
            <div className="space-y-4">
              {mode === 'rate' ? (
                <div className="rounded-2xl bg-[#0b0c10]/70 border border-white/[0.08] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-[#9ca3af]">{t.duelScoreRangeLabel}</span>
                  <div className="flex items-center gap-2 font-mono-num">
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={minScale}
                      onChange={(e) =>
                        setMinScale(Math.max(0, Math.min(99, Number(e.target.value) || 0)))
                      }
                      className="w-14 h-8 px-2 rounded-lg bg-[#13151c] border border-white/10 text-center text-[#f3efe6]"
                    />
                    <span className="text-[#6b7280]">–</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={maxScale}
                      onChange={(e) =>
                        setMaxScale(Math.max(1, Math.min(100, Number(e.target.value) || 100)))
                      }
                      className="w-14 h-8 px-2 rounded-lg bg-[#13151c] border border-white/10 text-center text-[#f3efe6]"
                    />
                  </div>
                </div>
              ) : (
                lockedRating !== undefined && (
                  <div className="rounded-2xl bg-[#5fb38e]/10 border border-[#5fb38e]/25 px-3.5 py-2.5 text-xs text-[#5fb38e]">
                    {t.duelSetupReorderNote(lockedRating)}
                  </div>
                )
              )}

              <p className="text-[11px] text-[#9ca3af]">{t.duelManualOrderHint}</p>

              {saveError && (
                <div className="rounded-xl bg-[#d95d4e]/15 border border-[#d95d4e]/40 px-3 py-2 text-xs text-[#e87c6f]">
                  {saveError}
                </div>
              )}

              <div className="max-h-72 sm:max-h-80 overflow-y-auto space-y-1.5 pr-1">
                {draftEntries.map((entry, idx) => (
                  <div
                    key={entry.item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0b0c10]/70 border border-white/[0.07] text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-mono-num font-bold text-[#e09f5a] w-7 shrink-0">
                        #{entry.rank}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[#f3efe6] font-medium truncate">
                            {entry.item.title}
                          </span>
                          {entry.isTied && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ca3af] shrink-0">
                              {t.duelTiedBadge}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6b7280] truncate">
                          {entry.item.artist_name}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {mode === 'rate' ? (
                        <div className="flex items-center gap-1.5 font-mono-num mr-1">
                          {entry.item.rating !== null && entry.item.rating !== undefined && (
                            <span className="text-[#6b7280] hidden sm:inline">
                              {entry.item.rating} →
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30 font-bold">
                            {proposedScores[idx]}
                          </span>
                        </div>
                      ) : (
                        lockedRating !== undefined && (
                          <span className="font-mono-num px-2 py-0.5 rounded-md bg-white/[0.06] text-[#d1d5db] mr-1">
                            {lockedRating}
                          </span>
                        )
                      )}

                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveDraftItem(idx, -1)}
                        aria-label="Move up"
                        className="w-6 h-6 rounded-md bg-white/[0.05] hover:bg-white/15 disabled:opacity-30 flex items-center justify-center text-[#d1d5db] cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftEntries.length - 1}
                        onClick={() => moveDraftItem(idx, 1)}
                        aria-label="Move down"
                        className="w-6 h-6 rounded-md bg-white/[0.05] hover:bg-white/15 disabled:opacity-30 flex items-center justify-center text-[#d1d5db] cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 bg-[#0b0c10]/40">
          <div>
            {phase === 'duel' && !shouldAutoStart && (
              <button
                type="button"
                onClick={() => setPhase('setup')}
                className="h-9 px-3 rounded-xl text-xs font-medium text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
              >
                {t.duelRestartSetupBtn}
              </button>
            )}
            {phase === 'results' && history.length > 1 && (
              <button
                type="button"
                onClick={handleUndo}
                className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-[#d1d5db] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>{t.duelUndoBtn}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-[#f3efe6] cursor-pointer"
            >
              {t.duelCancelBtn}
            </button>

            {phase === 'setup' && (
              <button
                type="button"
                onClick={startDuel}
                className="h-9 px-4 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-xs font-bold text-[#0b0c10] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Swords className="w-3.5 h-3.5" />
                <span>{t.duelStartBtn}</span>
              </button>
            )}

            {phase === 'results' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleApply()}
                className="h-9 px-4 rounded-xl bg-[#5fb38e] hover:bg-[#4da37d] disabled:opacity-60 text-xs font-semibold text-[#0b0c10] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>
                  {mode === 'reorder' ? t.duelApplyOrderBtn : t.duelApplyScoresBtn}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
