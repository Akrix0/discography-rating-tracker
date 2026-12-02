import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Disc3, Loader2, Pause, Play, Swords, X } from 'lucide-react';
import { api } from '../api';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';
import type { Song } from '../types';

interface TrackDuelModalProps {
  title: string;
  songs: Song[];
  onClose: () => void;
  onApplied: () => void;
}

interface EloEntry {
  song: Song;
  elo: number;
  matches: number;
}

function pickNextPair(entries: EloEntry[], seenPairs: Set<string>): [number, number] {
  const indexed = entries.map((e, i) => ({ ...e, i })).sort((a, b) => a.matches - b.matches || Math.random() - 0.5);
  let bestPair: [number, number] = [0, 1];
  let bestScore = Infinity;

  for (let p = 0; p < Math.min(indexed.length, 10); p++) {
    for (let q = p + 1; q < indexed.length; q++) {
      const a = indexed[p];
      const b = indexed[q];
      const key = a.i < b.i ? `${a.i}:${b.i}` : `${b.i}:${a.i}`;
      const repeatPenalty = seenPairs.has(key) ? 10000 : 0;
      const score = repeatPenalty + Math.abs(a.elo - b.elo) + (a.matches + b.matches) * 60;
      if (score < bestScore) {
        bestScore = score;
        bestPair = [a.i, b.i];
      }
    }
  }
  return bestPair;
}

export function TrackDuelModal({ title, songs, onClose, onApplied }: TrackDuelModalProps) {
  const { lang } = usePreferences();
  const { currentTrack, isPlaying, playSong } = usePlayer();
  const pool = useMemo(() => songs.slice(0, 25), [songs]);
  const totalRounds = useMemo(() => Math.min(30, Math.max(4, Math.ceil(pool.length * 1.8))), [pool.length]);

  const [entries, setEntries] = useState<EloEntry[]>(() =>
    pool.map((song) => ({ song, elo: 1500, matches: 0 }))
  );
  const [seenPairs, setSeenPairs] = useState<Set<string>>(() => new Set());
  const [pair, setPair] = useState<[number, number]>(() => [0, Math.min(1, pool.length - 1)]);
  const [round, setRound] = useState(0);
  const [finished, setFinished] = useState(false);

  const [minScale, setMinScale] = useState(60);
  const [maxScale, setMaxScale] = useState(100);
  const [saving, setSaving] = useState(false);

  const handleChoice = useCallback(
    (outcome: 'A' | 'B' | 'tie') => {
      if (finished || pool.length < 2) return;
      const [idxA, idxB] = pair;
      const a = entries[idxA];
      const b = entries[idxB];
      if (!a || !b) return;

      const expA = 1 / (1 + Math.pow(10, (b.elo - a.elo) / 400));
      const expB = 1 - expA;
      const scoreA = outcome === 'A' ? 1 : outcome === 'B' ? 0 : 0.5;
      const scoreB = 1 - scoreA;
      const K = 32;

      const nextEntries = entries.map((e, i) => {
        if (i === idxA) return { ...e, elo: e.elo + K * (scoreA - expA), matches: e.matches + 1 };
        if (i === idxB) return { ...e, elo: e.elo + K * (scoreB - expB), matches: e.matches + 1 };
        return e;
      });

      const key = idxA < idxB ? `${idxA}:${idxB}` : `${idxB}:${idxA}`;
      const nextSeen = new Set(seenPairs);
      nextSeen.add(key);

      const nextRound = round + 1;
      setEntries(nextEntries);
      setSeenPairs(nextSeen);
      setRound(nextRound);

      if (nextRound >= totalRounds) {
        setFinished(true);
      } else {
        setPair(pickNextPair(nextEntries, nextSeen));
      }
    },
    [finished, pool.length, pair, entries, seenPairs, round, totalRounds]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (finished) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleChoice('A');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleChoice('B');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleChoice('tie');
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finished, handleChoice, onClose]);

  const rankedDraft = useMemo(() => {
    const sorted = [...entries].sort((a, b) => b.elo - a.elo);
    const minElo = Math.min(...sorted.map((s) => s.elo));
    const maxElo = Math.max(...sorted.map((s) => s.elo));
    const lo = Math.min(minScale, maxScale);
    const hi = Math.max(minScale, maxScale);

    return sorted.map((entry, idx) => {
      const ratio = maxElo === minElo ? 0.5 : (entry.elo - minElo) / (maxElo - minElo);
      const proposedScore = Math.round(lo + ratio * (hi - lo));
      return {
        ...entry,
        rank: idx + 1,
        proposedScore,
      };
    });
  }, [entries, minScale, maxScale]);

  const allSameExistingRating = useMemo(() => {
    const first = pool[0]?.rating;
    return first !== null && first !== undefined && pool.every((s) => s.rating === first);
  }, [pool]);

  const handleApplyScores = async () => {
    setSaving(true);
    try {
      await api.bulkSaveSongRatings(
        rankedDraft.map((item) => ({
          songId: item.song.id,
          rating: item.proposedScore,
          rankOrder: item.rank,
        })),
        'Track Duel'
      );
      onApplied();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleApplyOrderOnly = async () => {
    const targetRating = pool[0]?.rating;
    if (targetRating === null || targetRating === undefined) return;
    setSaving(true);
    try {
      await api.reorderSongsByRating(
        targetRating,
        rankedDraft.map((item) => item.song.id)
      );
      onApplied();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const trackA = entries[pair[0]]?.song;
  const trackB = entries[pair[1]]?.song;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl bg-[#13151c] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#d95d4e]/15 border border-[#d95d4e]/35 flex items-center justify-center shrink-0">
              <Swords className="w-4 h-4 text-[#e09f5a]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                {lang === 'uk' ? `Дуель треків: ${title}` : `Track Duel: ${title}`}
              </h2>
              <p className="text-[11px] text-[#9ca3af] font-mono-num">
                {finished
                  ? lang === 'uk'
                    ? 'Чернетка результатів (нічого ще не збережено)'
                    : 'Draft results (nothing saved yet)'
                  : lang === 'uk'
                    ? `Раунд ${round + 1} з ${totalRounds} · ${pool.length} треків`
                    : `Round ${round + 1} of ${totalRounds} · ${pool.length} tracks`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {!finished && trackA && trackB ? (
            <>
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#e09f5a] transition-all duration-300"
                  style={{ width: `${Math.round((round / totalRounds) * 100)}%` }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {[
                  { key: 'A' as const, song: trackA, sideLabel: '← A' },
                  { key: 'B' as const, song: trackB, sideLabel: 'B →' },
                ].map(({ key, song, sideLabel }) => {
                  const playingThis = currentTrack?.id === song.id && isPlaying;
                  return (
                    <div
                      key={`${key}-${song.id}`}
                      className="rounded-2xl bg-[#0b0c10]/80 border border-white/10 p-4 flex flex-col justify-between gap-4 hover:border-[#e09f5a]/50 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-mono-num text-[#6b7280]">{sideLabel}</span>
                          <button
                            type="button"
                            onClick={() => void playSong(song)}
                            className="w-9 h-9 rounded-full bg-[#e09f5a]/20 hover:bg-[#e09f5a] text-[#e09f5a] hover:text-[#0b0c10] flex items-center justify-center transition-colors cursor-pointer"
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
                              <img src={song.cover_url} alt={song.title} className="w-full h-full object-cover" />
                            ) : (
                              <Disc3 className="w-6 h-6 text-[#e09f5a]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#f3efe6] line-clamp-2">{song.title}</div>
                            <div className="text-xs text-[#9ca3af] truncate">{song.artist_name}</div>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleChoice(key)}
                        className="w-full h-10 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                      >
                        {lang === 'uk' ? 'Обрати цей трек' : 'Pick this track'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleChoice('tie')}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-medium text-[#d1d5db] cursor-pointer"
                >
                  {lang === 'uk' ? '↓ Нічия / Складно обрати' : '↓ Tie / Too close'}
                </button>
                <button
                  type="button"
                  onClick={() => setFinished(true)}
                  className="px-3 py-2 rounded-xl text-xs font-medium text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
                >
                  {lang === 'uk' ? 'Завершити достроково і переглянути' : 'Finish early & preview'}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#0b0c10]/70 border border-white/[0.08] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-[#9ca3af]">
                  {lang === 'uk' ? 'Діапазон балів для чернетки:' : 'Score range for draft:'}
                </span>
                <div className="flex items-center gap-2 font-mono-num">
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={minScale}
                    onChange={(e) => setMinScale(Math.max(0, Math.min(99, Number(e.target.value) || 0)))}
                    className="w-14 h-8 px-2 rounded-lg bg-[#13151c] border border-white/10 text-center text-[#f3efe6]"
                  />
                  <span className="text-[#6b7280]">–</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={maxScale}
                    onChange={(e) => setMaxScale(Math.max(1, Math.min(100, Number(e.target.value) || 100)))}
                    className="w-14 h-8 px-2 rounded-lg bg-[#13151c] border border-white/10 text-center text-[#f3efe6]"
                  />
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {rankedDraft.map((item) => (
                  <div
                    key={item.song.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0b0c10]/70 border border-white/[0.07] text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-num font-bold text-[#e09f5a] w-6 shrink-0">
                        #{item.rank}
                      </span>
                      <span className="text-[#f3efe6] font-medium truncate">{item.song.title}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono-num shrink-0">
                      {item.song.rating !== null && (
                        <span className="text-[#6b7280]">{item.song.rating} →</span>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30 font-bold">
                        {item.proposedScore}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-6 py-3.5 border-t border-white/[0.08] flex flex-wrap items-center justify-end gap-2 bg-[#0b0c10]/40">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-[#f3efe6] cursor-pointer"
          >
            {lang === 'uk' ? 'Скасувати' : 'Cancel'}
          </button>
          {finished && allSameExistingRating && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleApplyOrderOnly()}
              className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-[#e09f5a] cursor-pointer"
            >
              {lang === 'uk' ? 'Застосувати лише порядок' : 'Apply order only'}
            </button>
          )}
          {finished && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleApplyScores()}
              className="h-9 px-4 rounded-xl bg-[#5fb38e] hover:bg-[#4da37d] text-xs font-semibold text-[#0b0c10] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{lang === 'uk' ? 'Застосувати запропоновані бали' : 'Apply suggested scores'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
