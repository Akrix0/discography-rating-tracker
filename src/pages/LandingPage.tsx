import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Disc3,
  HeartHandshake,
  Lock,
  Music2,
  Sliders,
  Sparkles,
  Swords,
} from 'lucide-react';
import { api } from '../api';
import { PreferencesToggle } from '../components/PreferencesToggle';
import { VinylStackEmblem } from '../components/VinylStackEmblem';
import { usePreferences } from '../context/PreferencesContext';
import type { PublicStatsResponse } from '../types';

export function LandingPage() {
  const { lang, t } = usePreferences();
  const [stats, setStats] = useState<PublicStatsResponse | null>(null);

  useEffect(() => {
    api
      .getPublicStats()
      .then(setStats)
      .catch(() => {});
  }, []);

  const features =
    lang === 'uk'
      ? [
          {
            icon: Disc3,
            title: 'Дискографії будь-яких артистів',
            desc: 'Імпортуйте альбоми, EP та сингли в 1 клік або оцінюйте окремі улюблені треки.',
          },
          {
            icon: Sliders,
            title: 'Оцінки 0–100, критерії та історія',
            desc: 'Ведіть детальну шкалу, критерії звучання, теги, історію змін і зашифровані нотатки.',
          },
          {
            icon: Swords,
            title: 'Дуелі треків і покроковий режим',
            desc: 'Обирайте кращий трек у швидких дуелях A vs B або закривайте цілий альбом за 3 хвилини.',
          },
          {
            icon: HeartHandshake,
            title: 'Друзі, сумісність смаків і чат',
            desc: 'Діліться публічним профілем, порівнюйте оцінки з друзями та обговорюйте релізи.',
          },
        ]
      : [
          {
            icon: Disc3,
            title: 'Full Artist Discographies',
            desc: 'Import albums, EPs, and singles in 1 click or quickly rate standalone tracks.',
          },
          {
            icon: Sliders,
            title: '0–100 Scores, Criteria & History',
            desc: 'Track granular ratings, sub-criteria, micro-tags, change history, and encrypted notes.',
          },
          {
            icon: Swords,
            title: 'Track Duels & Album Wizard',
            desc: 'Rank tracks effortlessly via A vs B duels or rate an entire album step-by-step.',
          },
          {
            icon: HeartHandshake,
            title: 'Friends, Taste Match & Chat',
            desc: 'Share your public profile link, compare scores with friends, and react in real time.',
          },
        ];

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-white/[0.07] bg-[#0b0c10]/85 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <VinylStackEmblem size="sm" />
            <span className="font-display font-bold text-sm sm:text-base text-[#f3efe6] truncate">
              {t.appTitle}
            </span>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <PreferencesToggle />
            <Link
              to="/login"
              className="h-9 px-3.5 sm:px-4 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <span>{t.signIn}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-14 space-y-10 sm:space-y-14">
        <section className="rounded-3xl bg-gradient-to-br from-[#171923] via-[#13151c] to-[#1a1418] border border-white/[0.08] p-6 sm:p-10 lg:p-12 flex flex-col lg:flex-row items-center justify-between gap-8">
          <div className="space-y-5 max-w-2xl text-center lg:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#e09f5a]/15 border border-[#e09f5a]/30 text-xs font-semibold text-[#e09f5a]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'uk' ? 'Персональний музичний трекер' : 'Personal Music Tracker'}</span>
            </div>

            <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold text-[#f3efe6] leading-tight">
              {lang === 'uk'
                ? 'Оцінюй дискографії, відкривай смак і ділися рейтингами'
                : 'Rate Discographies, Explore Your Taste & Share Rankings'}
            </h1>

            <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed">
              {lang === 'uk'
                ? 'Збирай повні каталоги виконавців, веди незалежні оцінки пісень і альбомів за шкалою 0–100, порівнюй смаки з друзями та зберігай приватні зашифровані нотатки.'
                : 'Collect complete artist catalogs, keep independent 0–100 scores for songs and albums, compare tastes with friends, and store encrypted personal notes.'}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-1">
              <Link
                to="/login"
                className="w-full sm:w-auto h-11 px-6 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#d95d4e]/25 transition-colors"
              >
                <span>{lang === 'uk' ? 'Створити профіль / Увійти' : 'Get Started / Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <div className="inline-flex items-center gap-1.5 text-xs text-[#9ca3af]">
                <Lock className="w-3.5 h-3.5 text-[#5fb38e]" />
                <span>
                  {lang === 'uk'
                    ? 'Нотатки шифруються AES-256-GCM · Гнучка приватність'
                    : 'AES-256-GCM encrypted notes · Granular privacy'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center gap-5 shrink-0">
            <VinylStackEmblem size="lg" />
            {stats && (
              <div className="grid grid-cols-3 gap-2.5 text-center">
                {[
                  { label: lang === 'uk' ? 'Артисти' : 'Artists', val: stats.artists },
                  { label: lang === 'uk' ? 'Пісні' : 'Songs', val: stats.songs },
                  { label: lang === 'uk' ? 'Оцінки' : 'Ratings', val: stats.ratings },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="px-3 py-2 rounded-xl bg-[#0b0c10]/70 border border-white/[0.08]"
                  >
                    <div className="font-mono-num text-base sm:text-lg font-bold text-[#e09f5a]">
                      {item.val}
                    </div>
                    <div className="text-[10px] text-[#9ca3af]">{item.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {features.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-5 space-y-2.5"
              >
                <div className="w-9 h-9 rounded-xl bg-[#e09f5a]/15 border border-[#e09f5a]/30 flex items-center justify-center">
                  <Icon className="w-4 h-4 text-[#e09f5a]" />
                </div>
                <h2 className="text-sm sm:text-base font-bold text-[#f3efe6]">{f.title}</h2>
                <p className="text-xs text-[#9ca3af] leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </section>
      </main>

      <footer className="border-t border-white/[0.06] py-5 text-center text-xs text-[#6b7280] flex items-center justify-center gap-2">
        <Music2 className="w-3.5 h-3.5 text-[#e09f5a]" />
        <span>Discography &amp; Rating Tracker</span>
      </footer>
    </div>
  );
}
