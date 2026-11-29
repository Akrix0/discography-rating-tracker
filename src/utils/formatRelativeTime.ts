export function formatRelativeRatedAt(
  iso: string | null | undefined,
  lang: 'uk' | 'en'
): { short: string; exact: string } | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;

  const date = new Date(ts);
  const locale = lang === 'uk' ? 'uk-UA' : 'en-US';
  const exact = date.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) {
    return { short: lang === 'uk' ? 'щойно' : 'just now', exact };
  }
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    return { short: lang === 'uk' ? `${mins} хв тому` : `${mins}m ago`, exact };
  }
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) {
    return { short: lang === 'uk' ? `${hrs} год тому` : `${hrs}h ago`, exact };
  }
  const days = Math.floor(hrs / 24);
  if (days < 7) {
    return { short: lang === 'uk' ? `${days} дн тому` : `${days}d ago`, exact };
  }

  const sameYear = date.getFullYear() === new Date().getFullYear();
  const short = date.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: '2-digit' }),
  });
  return { short, exact };
}
