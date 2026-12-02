import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Loader2,
  Pause,
  Play,
  SkipForward,
  Trophy,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';
import type { ReleaseDetail, ReleaseTrack, UserTag } from '../types';

interface AlbumRatingWizardModalProps {
  release: ReleaseDetail;
  onClose: () => void;
  onCompleted: () => void;
}

const QUICK_SCORES = [50, 65, 75, 85, 92, 100];
const WIZARD_PRESET_TAGS = {
  uk: ['нічний', 'енергійний', 'текст', 'продакшн', 'вокал'],
  en: ['night', 'energetic', 'lyrics', 'production', 'vocals'],
};

export function AlbumRatingWizardModal({
  release,
  onClose,
  onCompleted,
}: AlbumRatingWizardModalProps) {
  const { lang } = usePreferences();
  const { currentTrack, isPlaying, playSong } = usePlayer();
  const tracks = release.tracks;
  const [stepIndex, setStepIndex] = useState(0); // 0..tracks.length-1 = track, tracks.length = final summary
  const [scores, setScores] = useState<Record<number, number | null>>(() => {
    const init: Record<number, number | null> = {};
    for (const tr of tracks) init[tr.id] = tr.rating;
    return init;
  });
  const [notes, setNotes] = useState<Record<number, string>>(() => {
    const init: Record<number, string> = {};
    for (const tr of tracks) init[tr.id] = tr.note || '';
    return init;
  });
  const [trackTags, setTrackTags] = useState<Record<number, UserTag[]>>(() => {
    const init: Record<number, UserTag[]> = {};
    for (const tr of tracks) init[tr.id] = tr.tags || [];
    return init;
  });

  const [releaseScore, setReleaseScore] = useState<number | null>(release.rating);
  const [releaseNote, setReleaseNote] = useState<string>(release.note || '');
  const [bestSongId, setBestSongId] = useState<number | null>(release.best_song_id);
  const [saving, setSaving] = useState(false);

  const isSummary = stepIndex >= tracks.length;
  const activeTrack: ReleaseTrack | undefined = tracks[stepIndex];

  const ratedValues = useMemo(
    () =>
      Object.values(scores).filter((v): v is number => typeof v === 'number' && !Number.isNaN(v)),
    [scores]
  );
  const avgTrackScore = useMemo(() => {
    if (ratedValues.length === 0) return null;
    return Math.round((ratedValues.reduce((a, b) => a + b, 0) / ratedValues.length) * 10) / 10;
  }, [ratedValues]);

  const suggestedBestTrackId = useMemo(() => {
    let bestId: number | null = null;
    let bestVal = -1;
    for (const tr of tracks) {
      const s = scores[tr.id];
      if (typeof s === 'number' && s > bestVal) {
        bestVal = s;
        bestId = tr.id;
      }
    }
    return bestId;
  }, [tracks, scores]);

  const saveTrackAndAdvance = useCallback(
    async (direction: 1 | -1 | 0) => {
      if (activeTrack) {
        setSaving(true);
        try {
          const val = scores[activeTrack.id];
          if (val !== activeTrack.rating) {
            await api.saveSongRating(activeTrack.id, val ?? null);
          }
          const noteVal = notes[activeTrack.id] ?? '';
          if (noteVal !== (activeTrack.note || '')) {
            await api.saveSongNote(activeTrack.id, noteVal);
          }
        } finally {
          setSaving(false);
        }
      }
      if (direction !== 0) {
        setStepIndex((prev) => {
          const next = Math.max(0, Math.min(tracks.length, prev + direction));
          if (next === tracks.length) {
            if (bestSongId === null && suggestedBestTrackId !== null) {
              setBestSongId(suggestedBestTrackId);
            }
            if (releaseScore === null && avgTrackScore !== null) {
              setReleaseScore(Math.round(avgTrackScore));
            }
          }
          return next;
        });
      }
    },
    [
      activeTrack,
      scores,
      notes,
      tracks.length,
      bestSongId,
      suggestedBestTrackId,
      releaseScore,
      avgTrackScore,
    ]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        onClose();
      } else if (!isSummary && e.key === 'ArrowRight') {
        void saveTrackAndAdvance(1);
      } else if (e.key === 'ArrowLeft') {
        void saveTrackAndAdvance(-1);
      } else if (!isSummary && e.key === 'Enter') {
        e.preventDefault();
        void saveTrackAndAdvance(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, isSummary, saveTrackAndAdvance]);

  const handleToggleWizardTag = async (trackId: number, presetName: string) => {
    const cur = trackTags[trackId] || [];
    const existing = cur.find((t0) => t0.name.toLowerCase() === presetName.toLowerCase());
    if (existing) {
      const nextIds = cur.filter((t0) => t0.id !== existing.id).map((t0) => t0.id);
      const res = await api.setRatingTags('song', trackId, nextIds);
      setTrackTags((prev) => ({ ...prev, [trackId]: res.tags }));
    } else {
      const { tag } = await api.createTag(presetName);
      const nextIds = [...cur.map((t0) => t0.id), tag.id].slice(0, 5);
      const res = await api.setRatingTags('song', trackId, nextIds);
      setTrackTags((prev) => ({ ...prev, [trackId]: res.tags }));
    }
  };

  const handleFinishSummary = async () => {
    setSaving(true);
    try {
      if (releaseScore !== release.rating) {
        await api.saveReleaseRating(release.id, releaseScore);
      }
      if (releaseNote !== (release.note || '')) {
        await api.saveReleaseNote(release.id, releaseNote);
      }
      if (bestSongId !== release.best_song_id) {
        await api.setReleaseBestTrack(release.id, bestSongId);
      }
      onCompleted();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const progressPct = Math.round(((Math.min(stepIndex, tracks.length)) / tracks.length) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-3xl bg-[#13151c] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#e09f5a]/15 border border-[#e09f5a]/35 flex items-center justify-center shrink-0">
              <Wand2 className="w-4 h-4 text-[#e09f5a]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                {release.title}
              </h2>
              <p className="text-[11px] text-[#9ca3af] font-mono-num">
                {isSummary
                  ? lang === 'uk'
                    ? 'Фінальний підсумок релізу'
                    : 'Final Release Summary'
                  : lang === 'uk'
                    ? `Трек ${stepIndex + 1} з ${tracks.length}`
                    : `Track ${stepIndex + 1} of ${tracks.length}`}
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

        <div className="w-full h-1.5 bg-white/10">
          <div
            className="h-full bg-gradient-to-r from-[#d95d4e] via-[#e09f5a] to-[#5fb38e] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {!isSummary && activeTrack ? (
            <>
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                  {release.cover_url ? (
                    <img src={release.cover_url} alt={release.title} className="w-full h-full object-cover" />
                  ) : (
                    <Disc3 className="w-7 h-7 text-[#e09f5a]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-base sm:text-lg font-bold text-[#f3efe6] break-words">
                    {activeTrack.track_number}. {activeTrack.title}
                  </div>
                  <div className="text-xs text-[#9ca3af]">{release.artist_name}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void playSong(activeTrack)}
                  className="w-10 h-10 rounded-full bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label={`Play ${activeTrack.title}`}
                >
                  {currentTrack?.id === activeTrack.id && isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
              </div>

              <div className="space-y-3 rounded-2xl bg-[#0b0c10]/70 border border-white/[0.08] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#9ca3af] font-medium">
                    {lang === 'uk' ? 'Оцінка треку' : 'Track Rating'}
                  </span>
                  <span className="font-mono-num text-xl font-bold text-[#e09f5a]">
                    {scores[activeTrack.id] ?? '—'}
                    <span className="text-xs text-[#6b7280] font-normal">/100</span>
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SCORES.map((qs) => (
                    <button
                      key={qs}
                      type="button"
                      onClick={() => setScores((prev) => ({ ...prev, [activeTrack.id]: qs }))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono-num font-bold border cursor-pointer transition-colors ${
                        scores[activeTrack.id] === qs
                          ? 'bg-[#e09f5a] text-[#0b0c10] border-[#e09f5a]'
                          : 'bg-[#13151c] text-[#d1d5db] border-white/10 hover:border-[#e09f5a]/45'
                      }`}
                    >
                      {qs}
                    </button>
                  ))}
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  value={scores[activeTrack.id] ?? 75}
                  onChange={(e) =>
                    setScores((prev) => ({ ...prev, [activeTrack.id]: Number(e.target.value) }))
                  }
                  className="w-full h-2 accent-[#e09f5a] cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {WIZARD_PRESET_TAGS[lang].map((preset) => {
                    const active = (trackTags[activeTrack.id] || []).some(
                      (t0) => t0.name.toLowerCase() === preset.toLowerCase()
                    );
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => void handleToggleWizardTag(activeTrack.id, preset)}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-[#e09f5a] text-[#0b0c10] border-[#e09f5a] font-semibold'
                            : 'bg-[#0b0c10]/60 text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
                        }`}
                      >
                        #{preset}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  value={notes[activeTrack.id] || ''}
                  onChange={(e) =>
                    setNotes((prev) => ({ ...prev, [activeTrack.id]: e.target.value }))
                  }
                  placeholder={lang === 'uk' ? 'Коротка нотатка до треку (опціонально)…' : 'Short track note (optional)…'}
                  className="w-full rounded-xl bg-[#0b0c10]/70 border border-white/10 px-3 py-2 text-xs text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
                />
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#0b0c10]/70 border border-white/[0.08] p-4 flex items-center justify-between">
                <span className="text-xs text-[#9ca3af]">
                  {lang === 'uk' ? 'Середня оцінка по треках:' : 'Average track rating:'}
                </span>
                <span className="font-mono-num text-lg font-bold text-[#5fb38e]">
                  {avgTrackScore !== null ? `${avgTrackScore}/100` : '—'}
                </span>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#f3efe6]">
                  {lang === 'uk' ? 'Суб’єктивна оцінка альбому (0–100)' : 'Album Subjective Rating (0–100)'}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={releaseScore ?? Math.round(avgTrackScore || 75)}
                    onChange={(e) => setReleaseScore(Number(e.target.value))}
                    className="flex-1 h-2 accent-[#e09f5a] cursor-pointer"
                  />
                  <span className="font-mono-num text-lg font-bold text-[#e09f5a] w-16 text-right">
                    {releaseScore ?? '—'}/100
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#f3efe6] flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-[#f3c969]" />
                  <span>{lang === 'uk' ? 'Найкращий трек релізу' : 'Best Track on Release'}</span>
                </label>
                <select
                  value={bestSongId ? String(bestSongId) : ''}
                  onChange={(e) => setBestSongId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-xs sm:text-sm text-[#f3efe6]"
                >
                  <option value="">{lang === 'uk' ? 'Не обрано' : 'None'}</option>
                  {tracks.map((tr) => (
                    <option key={tr.id} value={String(tr.id)}>
                      {tr.track_number}. {tr.title} {scores[tr.id] != null ? `(${scores[tr.id]})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                value={releaseNote}
                onChange={(e) => setReleaseNote(e.target.value)}
                placeholder={lang === 'uk' ? 'Загальне враження від релізу…' : 'Overall release note…'}
                className="w-full rounded-xl bg-[#0b0c10]/70 border border-white/10 px-3 py-2 text-xs text-[#f3efe6] placeholder:text-[#6b7280]"
              />
            </div>
          )}
        </div>

        <div className="px-4 sm:px-6 py-3.5 border-t border-white/[0.08] flex items-center justify-between gap-2 bg-[#0b0c10]/40">
          <button
            type="button"
            disabled={stepIndex === 0 || saving}
            onClick={() => void saveTrackAndAdvance(-1)}
            className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/10 disabled:opacity-35 text-xs font-medium text-[#f3efe6] inline-flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{lang === 'uk' ? 'Назад' : 'Back'}</span>
          </button>

          {!isSummary ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setStepIndex((p) => Math.min(tracks.length, p + 1))}
                className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/10 text-xs font-medium text-[#9ca3af] inline-flex items-center gap-1 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>{lang === 'uk' ? 'Пропустити' : 'Skip'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveTrackAndAdvance(1)}
                className="h-9 px-4 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-xs font-semibold text-[#0b0c10] inline-flex items-center gap-1 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {stepIndex === tracks.length - 1
                    ? lang === 'uk'
                      ? 'До підсумку'
                      : 'Summary'
                    : lang === 'uk'
                      ? 'Далі'
                      : 'Next'}
                </span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinishSummary()}
              className="h-9 px-4 rounded-xl bg-[#5fb38e] hover:bg-[#4da37d] text-xs font-semibold text-[#0b0c10] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{lang === 'uk' ? 'Завершити' : 'Finish'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
