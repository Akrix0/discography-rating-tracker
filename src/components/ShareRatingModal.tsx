import { useEffect, useState } from 'react';
import { Disc3, Loader2, Music2, Search, Send, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import type { PublicRatedRelease, PublicRatedSong } from '../types';

export interface ShareRatingSelection {
  targetType: 'song' | 'release';
  targetId: number;
  ownerId: number;
  title: string;
  artistName: string;
  rating: number | null;
  coverUrl: string | null;
}

interface ShareRatingModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (selection: ShareRatingSelection) => void;
}

export function ShareRatingModal({ open, onClose, onSelect }: ShareRatingModalProps) {
  const { user } = useAuth();
  const { t } = usePreferences();

  const [tab, setTab] = useState<'songs' | 'releases'>('songs');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [songs, setSongs] = useState<PublicRatedSong[]>([]);
  const [releases, setReleases] = useState<PublicRatedRelease[]>([]);

  useEffect(() => {
    if (!open || !user?.id) return;
    setLoading(true);
    void api
      .getUserProfile(user.id)
      .then((res) => {
        setSongs(res.ratedSongs.filter((s) => s.rating !== null));
        setReleases(res.ratedReleases.filter((r) => r.rating !== null));
      })
      .finally(() => setLoading(false));
  }, [open, user?.id]);

  if (!open || !user) return null;

  const qLower = q.trim().toLowerCase();
  const filteredSongs = songs.filter(
    (s) =>
      !qLower ||
      s.title.toLowerCase().includes(qLower) ||
      s.artist_name.toLowerCase().includes(qLower)
  );
  const filteredReleases = releases.filter(
    (r) =>
      !qLower ||
      r.title.toLowerCase().includes(qLower) ||
      r.artist_name.toLowerCase().includes(qLower)
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#13151c] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-[#e09f5a]" />
            <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6]">
              {t.shareToChatTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 border-b border-white/[0.06] space-y-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('songs')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'songs' ? 'bg-[#d95d4e] text-white' : 'bg-white/[0.05] text-[#9ca3af]'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span>{t.searchTabSongs} ({songs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('releases')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'releases' ? 'bg-[#d95d4e] text-white' : 'bg-white/[0.05] text-[#9ca3af]'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              <span>{t.searchTabReleases} ({releases.length})</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.searchSongsPlaceholder}
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
            />
          </div>
        </div>

        <div className="overflow-y-auto p-3 space-y-2">
          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#e09f5a]" />
            </div>
          ) : tab === 'songs' ? (
            filteredSongs.length === 0 ? (
              <p className="text-xs text-[#9ca3af] text-center py-6">{t.noSharedItems}</p>
            ) : (
              filteredSongs.slice(0, 40).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSelect({
                      targetType: 'song',
                      targetId: s.id,
                      ownerId: user.id,
                      title: s.title,
                      artistName: s.artist_name,
                      rating: s.rating,
                      coverUrl: s.cover_url,
                    });
                    onClose();
                  }}
                  className="w-full text-left rounded-xl bg-[#0b0c10]/70 hover:bg-white/[0.06] border border-white/[0.07] p-2.5 flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#1a1d27] shrink-0 flex items-center justify-center">
                      {s.cover_url ? (
                        <img src={s.cover_url} alt={s.title} className="w-full h-full object-cover" />
                      ) : (
                        <Music2 className="w-4 h-4 text-[#6b7280]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#f3efe6] truncate">{s.title}</div>
                      <div className="text-[11px] text-[#9ca3af] truncate">{s.artist_name}</div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30 font-mono-num text-xs font-bold shrink-0">
                    {s.rating}/100
                  </span>
                </button>
              ))
            )
          ) : filteredReleases.length === 0 ? (
            <p className="text-xs text-[#9ca3af] text-center py-6">{t.noSharedItems}</p>
          ) : (
            filteredReleases.slice(0, 40).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  onSelect({
                    targetType: 'release',
                    targetId: r.id,
                    ownerId: user.id,
                    title: r.title,
                    artistName: r.artist_name,
                    rating: r.rating,
                    coverUrl: r.cover_url,
                  });
                  onClose();
                }}
                className="w-full text-left rounded-xl bg-[#0b0c10]/70 hover:bg-white/[0.06] border border-white/[0.07] p-2.5 flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#1a1d27] shrink-0 flex items-center justify-center">
                    {r.cover_url ? (
                      <img src={r.cover_url} alt={r.title} className="w-full h-full object-cover" />
                    ) : (
                      <Disc3 className="w-4 h-4 text-[#6b7280]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#f3efe6] truncate">{r.title}</div>
                    <div className="text-[11px] text-[#9ca3af] truncate">{r.artist_name}</div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30 font-mono-num text-xs font-bold shrink-0">
                  {r.rating}/100
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
