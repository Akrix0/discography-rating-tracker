import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Calendar,
  Disc3,
  Flame,
  Music2,
  PieChart,
  Scale,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { api } from '../api';
import { useArtist } from '../context/ArtistContext';
import { usePreferences } from '../context/PreferencesContext';
import type { TasteAnalyticsResponse } from '../types';

export function AnalyticsPage() {
  const { selectedArtistId, selectedArtist, setSelectedArtistId } = useArtist();
  const { t } = usePreferences();
  const navigate = useNavigate();

  const [data, setData] = useState<TasteAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [distTab, setDistTab] = useState<'songs' | 'releases'>('songs');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getTasteAnalytics(selectedArtistId)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t.errorText);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedArtistId, t.errorText]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-32 rounded-3xl bg-[#13151c] border border-white/5" />
        <div className="h-72 rounded-2xl bg-[#13151c] border border-white/5" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-64 rounded-2xl bg-[#13151c] border border-white/5" />
          <div className="h-64 rounded-2xl bg-[#13151c] border border-white/5" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl bg-[#13151c] border border-[#d95d4e]/40 p-6 text-center">
        <p className="text-[#e87c6f] font-medium">{error || t.errorText}</p>
      </div>
    );
  }

  const hasAnyData = data.distribution.songs.total > 0 || data.distribution.releases.total > 0;
  const activeDist = distTab === 'songs' ? data.distribution.songs : data.distribution.releases;
  const maxBucket = Math.max(1, ...activeDist.buckets.map((b) => b.count));

  const openArtistOverview = (artistId: number) => {
    setSelectedArtistId(artistId);
    navigate('/');
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="rounded-3xl bg-gradient-to-br from-[#171923] via-[#13151c] to-[#1a1418] border border-white/[0.08] p-4 sm:p-6 lg:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#e09f5a]/15 border border-[#e09f5a]/30 text-xs font-medium text-[#e09f5a]">
            <PieChart className="w-3.5 h-3.5 shrink-0" />
            <span>{selectedArtist ? selectedArtist.name : t.overviewAllArtists}</span>
          </div>
          <h1 className="font-display text-xl sm:text-3xl font-bold text-[#f3efe6] break-words">
            {t.analyticsTitle}
          </h1>
          <p className="text-xs sm:text-sm text-[#9ca3af] max-w-2xl">{t.analyticsSubtitle}</p>
        </div>
      </section>

      {!hasAnyData ? (
        <section className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-10 text-center space-y-3">
          <BarChart3 className="w-10 h-10 text-[#4b5563] mx-auto" />
          <h2 className="font-display text-lg font-bold text-[#f3efe6]">
            {t.analyticsEmptyTitle}
          </h2>
          <p className="text-sm text-[#9ca3af] max-w-md mx-auto">{t.analyticsEmptyHint}</p>
          <div className="pt-2">
            <Link
              to="/songs"
              className="px-4 py-2 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Music2 className="w-4 h-4" />
              <span>{t.rateSongsBtn}</span>
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* 1. Score Distribution */}
          <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#e09f5a]" />
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                  {t.analyticsDistributionTitle}
                </h2>
              </div>
              <div className="inline-flex rounded-xl bg-[#0b0c10] p-1 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setDistTab('songs')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    distTab === 'songs'
                      ? 'bg-[#d95d4e] text-white'
                      : 'text-[#9ca3af] hover:text-[#f3efe6]'
                  }`}
                >
                  {t.analyticsSongsTab} ({data.distribution.songs.total})
                </button>
                <button
                  type="button"
                  onClick={() => setDistTab('releases')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    distTab === 'releases'
                      ? 'bg-[#d95d4e] text-white'
                      : 'text-[#9ca3af] hover:text-[#f3efe6]'
                  }`}
                >
                  {t.analyticsReleasesTab} ({data.distribution.releases.total})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.06] p-3.5">
                <div className="text-[11px] text-[#9ca3af]">{t.analyticsAverage}</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-[#e09f5a] mt-1">
                  {activeDist.average ?? '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.06] p-3.5">
                <div className="text-[11px] text-[#9ca3af]">{t.analyticsMedian}</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-[#f3efe6] mt-1">
                  {activeDist.median ?? '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.06] p-3.5">
                <div className="text-[11px] text-[#9ca3af]">{t.analyticsCount90Plus}</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-[#5fb38e] mt-1">
                  {activeDist.count90Plus}
                </div>
              </div>
              <div className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.06] p-3.5">
                <div className="text-[11px] text-[#9ca3af]">{t.analyticsCount100}</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-[#d95d4e] mt-1">
                  {activeDist.count100}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-44 pt-4">
              {activeDist.buckets.map((bucket) => {
                const heightPct =
                  activeDist.total > 0 ? Math.max(4, Math.round((bucket.count / maxBucket) * 100)) : 4;
                const isTop = bucket.key === '90-99' || bucket.key === '100';
                return (
                  <div key={bucket.key} className="flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="font-mono-num text-[11px] text-[#9ca3af]">
                      {bucket.count > 0 ? bucket.count : ''}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-lg transition-all duration-500 ${
                          bucket.count === 0
                            ? 'bg-white/[0.05]'
                            : isTop
                              ? 'bg-gradient-to-t from-[#d95d4e] to-[#e09f5a]'
                              : 'bg-gradient-to-t from-[#5fb38e]/70 to-[#5fb38e]'
                        }`}
                        style={{ height: `${bucket.count === 0 ? 4 : heightPct}%` }}
                        title={`${bucket.label}: ${bucket.count}`}
                      />
                    </div>
                    <span className="font-mono-num text-[10px] sm:text-xs text-[#d1d5db] whitespace-nowrap">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. Favorite Years & Decades */}
          <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#5fb38e]" />
              <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                {t.analyticsTimelineTitle}
              </h2>
            </div>

            {data.timeline.decades.length === 0 && data.timeline.years.length === 0 ? (
              <p className="text-xs sm:text-sm text-[#9ca3af]">{t.analyticsNotEnoughTimeline}</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9ca3af]">
                    {t.analyticsDecadesLabel}
                  </h3>
                  {data.timeline.decades.length === 0 ? (
                    <p className="text-xs text-[#6b7280]">{t.analyticsNotEnoughTimeline}</p>
                  ) : (
                    <div className="space-y-2.5">
                      {data.timeline.decades.map((d) => (
                        <div key={d.decade} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono-num font-semibold text-[#f3efe6]">
                              {d.label}
                            </span>
                            <span className="font-mono-num text-[#9ca3af]">
                              <strong className="text-[#e09f5a]">{d.avgRating}</strong> · {d.count}{' '}
                              {t.songsWord}
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#5fb38e] to-[#e09f5a]"
                              style={{ width: `${Math.min(100, d.avgRating)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9ca3af]">
                    {t.analyticsYearsLabel}
                  </h3>
                  {data.timeline.years.length === 0 ? (
                    <p className="text-xs text-[#6b7280]">{t.analyticsNotEnoughTimeline}</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                      {[...data.timeline.years]
                        .sort((a, b) => b.avgRating - a.avgRating)
                        .map((y) => (
                          <div
                            key={y.year}
                            className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.06] p-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-num text-sm font-bold text-[#f3efe6]">
                                {y.year}
                              </div>
                              <div className="text-[10px] text-[#9ca3af] font-mono-num">
                                {y.count} {t.songsWord}
                              </div>
                            </div>
                            <span className="font-mono-num text-sm font-bold text-[#e09f5a]">
                              {y.avgRating}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 3. Strictest & Most Generous Discographies */}
          <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#d95d4e]" />
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                  {t.analyticsGenerosityTitle}
                </h2>
              </div>
              {data.artistGenerosity.overallAverage !== null && (
                <span className="text-xs text-[#9ca3af] font-mono-num">
                  {t.analyticsVsOverall(data.artistGenerosity.overallAverage)}
                </span>
              )}
            </div>

            {data.artistGenerosity.mostGenerous.length === 0 ? (
              <p className="text-xs sm:text-sm text-[#9ca3af]">{t.analyticsNotEnoughArtists}</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5fb38e]">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>{t.analyticsMostGenerous}</span>
                  </div>
                  {data.artistGenerosity.mostGenerous.map((a) => (
                    <button
                      key={a.artistId}
                      type="button"
                      onClick={() => openArtistOverview(a.artistId)}
                      className="w-full text-left rounded-xl bg-[#0b0c10]/70 hover:bg-[#1a1d27] border border-white/[0.06] hover:border-white/15 p-3 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                          {a.imageUrl ? (
                            <img src={a.imageUrl} alt={a.name} className="w-full h-full object-cover" />
                          ) : (
                            <Disc3 className="w-4 h-4 text-[#4b5563]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#f3efe6] truncate">
                            {a.name}
                          </div>
                          <div className="text-[11px] text-[#9ca3af] font-mono-num">
                            {a.ratedCount} {t.songsWord}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <div className="text-sm font-bold text-[#f3efe6]">{a.avgRating}</div>
                        <div
                          className={`text-[11px] font-semibold ${
                            a.delta >= 0 ? 'text-[#5fb38e]' : 'text-[#e87c6f]'
                          }`}
                        >
                          {a.delta >= 0 ? `+${a.delta}` : a.delta}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e87c6f]">
                    <TrendingDown className="w-3.5 h-3.5" />
                    <span>{t.analyticsStrictest}</span>
                  </div>
                  {data.artistGenerosity.strictest.map((a) => (
                    <button
                      key={a.artistId}
                      type="button"
                      onClick={() => openArtistOverview(a.artistId)}
                      className="w-full text-left rounded-xl bg-[#0b0c10]/70 hover:bg-[#1a1d27] border border-white/[0.06] hover:border-white/15 p-3 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                          {a.imageUrl ? (
                            <img src={a.imageUrl} alt={a.name} className="w-full h-full object-cover" />
                          ) : (
                            <Disc3 className="w-4 h-4 text-[#4b5563]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#f3efe6] truncate">
                            {a.name}
                          </div>
                          <div className="text-[11px] text-[#9ca3af] font-mono-num">
                            {a.ratedCount} {t.songsWord}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <div className="text-sm font-bold text-[#f3efe6]">{a.avgRating}</div>
                        <div
                          className={`text-[11px] font-semibold ${
                            a.delta >= 0 ? 'text-[#5fb38e]' : 'text-[#e87c6f]'
                          }`}
                        >
                          {a.delta >= 0 ? `+${a.delta}` : a.delta}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 4. Album Algebra */}
          <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#e09f5a]" />
              <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                {t.analyticsAlgebraTitle}
              </h2>
            </div>

            {data.albumAlgebra.moreThanSum.length === 0 &&
            data.albumAlgebra.albumForHits.length === 0 ? (
              <p className="text-xs sm:text-sm text-[#9ca3af]">{t.analyticsNotEnoughAlgebra}</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5fb38e]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t.analyticsMoreThanSum}</span>
                  </div>
                  {data.albumAlgebra.moreThanSum.length === 0 ? (
                    <p className="text-xs text-[#6b7280]">—</p>
                  ) : (
                    data.albumAlgebra.moreThanSum.map((al) => (
                      <Link
                        key={al.releaseId}
                        to={`/releases/${al.slug}`}
                        className="rounded-xl bg-[#0b0c10]/70 hover:bg-[#1a1d27] border border-white/[0.06] hover:border-white/15 p-3 flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                            {al.coverUrl ? (
                              <img
                                src={al.coverUrl}
                                alt={al.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Disc3 className="w-5 h-5 text-[#4b5563]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#f3efe6] truncate">
                              {al.title}
                            </div>
                            <div className="text-[11px] text-[#9ca3af] truncate">
                              {al.artistName}
                              {al.releaseYear ? ` · ${al.releaseYear}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono-num shrink-0">
                          <div className="text-xs text-[#d1d5db]">
                            {t.analyticsAlbumScore}: <strong className="text-[#f3efe6]">{al.releaseRating}</strong> ·{' '}
                            {t.analyticsTracksAvg}: <span>{al.avgTrackRating}</span>
                          </div>
                          <div className="text-xs font-bold text-[#5fb38e]">+{al.delta}</div>
                        </div>
                      </Link>
                    ))
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e09f5a]">
                    <Flame className="w-3.5 h-3.5" />
                    <span>{t.analyticsAlbumForHits}</span>
                  </div>
                  {data.albumAlgebra.albumForHits.length === 0 ? (
                    <p className="text-xs text-[#6b7280]">—</p>
                  ) : (
                    data.albumAlgebra.albumForHits.map((al) => (
                      <Link
                        key={al.releaseId}
                        to={`/releases/${al.slug}`}
                        className="rounded-xl bg-[#0b0c10]/70 hover:bg-[#1a1d27] border border-white/[0.06] hover:border-white/15 p-3 flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                            {al.coverUrl ? (
                              <img
                                src={al.coverUrl}
                                alt={al.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Disc3 className="w-5 h-5 text-[#4b5563]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#f3efe6] truncate">
                              {al.title}
                            </div>
                            <div className="text-[11px] text-[#9ca3af] truncate">
                              {al.artistName}
                              {al.releaseYear ? ` · ${al.releaseYear}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono-num shrink-0">
                          <div className="text-xs text-[#d1d5db]">
                            {t.analyticsAlbumScore}: <strong className="text-[#f3efe6]">{al.releaseRating}</strong> ·{' '}
                            {t.analyticsTracksAvg}: <span>{al.avgTrackRating}</span>
                          </div>
                          <div className="text-xs font-bold text-[#e87c6f]">{al.delta}</div>
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
