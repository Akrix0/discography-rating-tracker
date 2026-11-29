import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Music2, Search, Sparkles, X } from 'lucide-react';
import { api, formatDuration } from '../api';
import { useArtist } from '../context/ArtistContext';
import { usePreferences } from '../context/PreferencesContext';
import type { ExternalTrackCandidate } from '../types';

export function QuickRateTrackModal() {
  const { isQuickRateModalOpen, closeQuickRateModal } = useArtist();
  const { t } = usePreferences();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ExternalTrackCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<ExternalTrackCandidate | null>(null);
  const [rating, setRating] = useState(85);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isQuickRateModalOpen) {
      setQuery('');
      setResults([]);
      setSelected(null);
      setRating(85);
      setNote('');
      setError(null);
      setSavedToast(false);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isQuickRateModalOpen]);

  useEffect(() => {
    if (!isQuickRateModalOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchExternalTracks(trimmed);
        setResults(res.tracks);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : t.errorText);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, isQuickRateModalOpen, t.errorText]);

  if (!isQuickRateModalOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      await api.quickRateTrack({
        ...selected,
        rating,
        note: note.trim(),
      });
      setSavedToast(true);
      window.dispatchEvent(new CustomEvent('dtr:library-updated'));
      window.setTimeout(() => {
        closeQuickRateModal();
      }, 650);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorText);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t.quickRateTitle}
    >
      <div className="w-full max-w-lg rounded-3xl bg-[#13151c] border border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-lg font-bold text-[#f3efe6] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#e09f5a]" />
              <span>{t.quickRateTitle}</span>
            </h2>
            <p className="text-xs text-[#9ca3af] mt-0.5">{t.quickRateSub}</p>
          </div>
          <button
            type="button"
            onClick={closeQuickRateModal}
            aria-label={t.close}
            className="p-1.5 rounded-lg text-[#9ca3af] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative shrink-0">
          <Search className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
            }}
            placeholder={t.quickRateSearchPlaceholder}
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#0b0c10] border border-white/15 text-sm text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
          />
        </div>

        {error && (
          <div className="rounded-xl bg-[#d95d4e]/15 border border-[#d95d4e]/35 px-3 py-2 text-xs text-[#f87171]">
            {error}
          </div>
        )}

        {savedToast && (
          <div className="rounded-xl bg-[#5fb38e]/15 border border-[#5fb38e]/35 px-3 py-2.5 text-xs font-semibold text-[#5fb38e] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{t.quickRateSavedMsg}</span>
          </div>
        )}

        {!selected ? (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
            {searching ? (
              <div className="py-10 flex flex-col items-center gap-2 text-xs text-[#9ca3af]">
                <Loader2 className="w-5 h-5 animate-spin text-[#e09f5a]" />
                <span>{t.quickRateSearching}</span>
              </div>
            ) : query.trim().length >= 2 && results.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9ca3af]">{t.quickRateNoResults}</div>
            ) : (
              results.map((item, idx) => (
                <button
                  key={`${item.spotifyId || item.title}-${item.artistName}-${idx}`}
                  type="button"
                  onClick={() => setSelected(item)}
                  className="w-full text-left rounded-xl bg-[#0b0c10]/70 hover:bg-[#1a1d27] border border-white/[0.07] hover:border-[#e09f5a]/45 p-2.5 flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                    {item.coverUrl ? (
                      <img src={item.coverUrl} alt={item.title} className="w-full h-full object-cover" />
                    ) : (
                      <Music2 className="w-5 h-5 text-[#4b5563]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[#f3efe6] truncate">{item.title}</div>
                    <div className="text-xs text-[#9ca3af] truncate">
                      <span className="text-[#e09f5a] font-medium">{item.artistName}</span>
                      {item.albumTitle && <span> · {item.albumTitle}</span>}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-0.5">
                    {item.durationMs && (
                      <div className="font-mono-num text-[11px] text-[#9ca3af]">
                        {formatDuration(item.durationMs)}
                      </div>
                    )}
                    <div className="text-[10px] uppercase font-mono-num text-[#6b7280]">
                      {item.source}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="rounded-xl bg-[#0b0c10]/80 border border-[#e09f5a]/35 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                  {selected.coverUrl ? (
                    <img src={selected.coverUrl} alt={selected.title} className="w-full h-full object-cover" />
                  ) : (
                    <Music2 className="w-5 h-5 text-[#e09f5a]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#f3efe6] truncate">{selected.title}</div>
                  <div className="text-xs text-[#9ca3af] truncate">
                    {selected.artistName}
                    {selected.albumTitle ? ` · ${selected.albumTitle}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-xs text-[#e09f5a] hover:underline shrink-0 cursor-pointer"
              >
                ×
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9ca3af]">{t.quickRateScoreLabel}</span>
                <span className="font-mono-num text-base font-bold text-[#5fb38e]">{rating}/100</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full h-2 rating-slider bg-white/10"
              />
            </div>

            <input
              type="text"
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.songNotePlaceholder}
              className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-xs sm:text-sm text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#d1d5db] cursor-pointer"
              >
                {t.close}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t.quickRateSaveBtn}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
