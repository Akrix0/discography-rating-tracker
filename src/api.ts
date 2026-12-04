import type {
  AdminAnalyticsResponse,
  ArtistCandidate,
  ArtistSummary,
  AuthUser,
  BlockedUserItem,
  ContentReportItem,
  ConversationSummaryDTO,
  DirectMessageDTO,
  FilterMetaResponse,
  FilterState,
  GlobalSearchResponse,
  GlobalStatsResponse,
  ImportJobStatus,
  ImportPreferences,
  MyBadgesResponse,
  NextUpResponse,
  NotificationsResponse,
  PrivacySettings,
  PublicStatsResponse,
  PublicUserCard,
  PublicUserProfileResponse,
  RatingCommentDTO,
  RatingCriteria,
  RatingHistoryItem,
  RatingInteractionsResponse,
  ReactionKey,
  ReactionSummary,
  Release,
  ReleaseDetail,
  SearchFilterTab,
  SocialOverviewResponse,
  Song,
  StatsResponse,
  TasteAnalyticsResponse,
  TelegramNotifPrefs,
  UserCompareResponse,
  UserTag,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'DiscographyTracker',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Помилка запиту (${res.status})`);
  }
  return data as T;
}

function buildFilterParams(f: FilterState, artistId: number | null): string {
  const params = new URLSearchParams();
  if (artistId) params.set('artistId', String(artistId));
  if (f.hideSecondary) params.set('hideSecondary', '1');
  if (f.hiddenFilter && f.hiddenFilter !== 'visible') params.set('hiddenFilter', f.hiddenFilter);
  if (f.q.trim()) params.set('q', f.q.trim());
  if (f.categories.length > 0) params.set('categories', f.categories.join(','));
  if (f.releaseTypes.length > 0) params.set('releaseTypes', f.releaseTypes.join(','));
  if (f.ratedStatus !== 'all') params.set('ratedStatus', f.ratedStatus);
  if (f.minRating > 0) params.set('minRating', String(f.minRating));
  if (f.maxRating < 100) params.set('maxRating', String(f.maxRating));
  if (f.year) params.set('year', f.year);
  if (f.tagId) params.set('tagId', String(f.tagId));
  params.set('sortBy', f.sortBy);
  params.set('sortDir', f.sortDir);
  return params.toString();
}

export const api = {
  // Auth
  getMe: () => request<{ user: AuthUser | null }>('/api/auth/me'),
  getAuthProviders: () =>
    request<{ googleEnabled: boolean; telegramBotUsername: string | null }>('/api/auth/providers'),
  login: (email: string, password: string) =>
    request<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, password: string, displayName: string) =>
    request<{ user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName }),
    }),
  startTelegramLink: (lang?: 'uk' | 'en') =>
    request<{ deepLink: string; botUsername: string; expiresInSec: number }>(
      '/api/auth/telegram/link-start',
      { method: 'POST', body: JSON.stringify({ lang }) }
    ),
  unlinkTelegram: () =>
    request<{ ok: boolean }>('/api/auth/telegram/unlink', { method: 'DELETE' }),
  updateTelegramSettings: (payload: {
    telegramLang?: 'uk' | 'en';
    telegramNotificationsEnabled?: boolean;
    telegramNotifPrefs?: Partial<TelegramNotifPrefs>;
  }) =>
    request<{ user: AuthUser }>('/api/auth/telegram/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  forgotPassword: (email: string, lang?: 'uk' | 'en') =>
    request<{ ok: boolean }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email, lang }),
    }),
  confirmPasswordReset: (payload: {
    email?: string;
    code?: string;
    resetToken?: string;
    newPassword: string;
  }) =>
    request<{ ok: boolean }>('/api/auth/reset-password/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  deleteAccount: (password: string) =>
    request<{ ok: boolean }>('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateProfile: (payload: {
    displayName?: string;
    bio?: string;
    avatarUrl?: string | null;
    email?: string;
    currentPassword?: string;
    newPassword?: string;
  }) =>
    request<{ user: AuthUser }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Artists & Catalog
  getArtists: () => request<{ artists: ArtistSummary[] }>('/api/artists'),
  searchArtists: (q: string) =>
    request<{ candidates: ArtistCandidate[] }>(`/api/artists/search?q=${encodeURIComponent(q)}`),
  importArtist: (payload: {
    name?: string;
    spotifyUrl?: string;
    spotifyId?: string | null;
    mbId?: string | null;
    deezerId?: string | null;
    itunesId?: string | null;
    imageUrl?: string | null;
    prefs: ImportPreferences;
    skipSpotifyApi?: boolean;
  }) =>
    request<{ jobId: string }>('/api/artists/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  syncArtist: (
    artistId: number,
    options?: { prefs?: ImportPreferences; skipSpotifyApi?: boolean }
  ) =>
    request<{ jobId: string }>(`/api/artists/${artistId}/sync`, {
      method: 'POST',
      body: JSON.stringify({
        ...(options?.prefs ? { prefs: options.prefs } : {}),
        skipSpotifyApi: options?.skipSpotifyApi === true,
      }),
    }),
  getJobStatus: (jobId: string) => request<ImportJobStatus>(`/api/jobs/${jobId}`),
  deleteArtist: (artistId: number) =>
    request<{ ok: boolean }>(`/api/artists/${artistId}`, { method: 'DELETE' }),

  getGlobalStats: () => request<GlobalStatsResponse>('/api/global/stats'),
  getStats: (artistId: number | null) =>
    request<StatsResponse>(`/api/stats${artistId ? `?artistId=${artistId}` : ''}`),
  getNextUp: (artistId: number | null, studioOnly = false) => {
    const p = new URLSearchParams();
    if (artistId) p.set('artistId', String(artistId));
    if (studioOnly) p.set('studioOnly', '1');
    const qs = p.toString();
    return request<NextUpResponse>(`/api/next-up${qs ? `?${qs}` : ''}`);
  },
  getTasteAnalytics: (artistId: number | null) =>
    request<TasteAnalyticsResponse>(
      `/api/analytics/taste${artistId ? `?artistId=${artistId}` : ''}`
    ),
  getFilterMeta: (artistId: number | null, hideSecondary: boolean) => {
    const p = new URLSearchParams();
    if (artistId) p.set('artistId', String(artistId));
    if (hideSecondary) p.set('hideSecondary', '1');
    return request<FilterMetaResponse>(`/api/filters/meta?${p.toString()}`);
  },
  getSongs: (filters: FilterState, artistId: number | null, standaloneOnly = false) => {
    const qs = buildFilterParams(filters, artistId);
    return request<{ total: number; songs: Song[] }>(
      `/api/songs?${qs}${standaloneOnly ? '&standaloneOnly=1' : ''}`
    );
  },
  getReleases: (filters: FilterState, artistId: number | null) =>
    request<{ total: number; hiddenTotal: number; releases: Release[] }>(
      `/api/releases?${buildFilterParams(filters, artistId)}`
    ),
  getReleaseDetail: (idOrSlug: string | number) =>
    request<ReleaseDetail>(`/api/releases/${idOrSlug}`),

  setReleaseHidden: (releaseId: number, hidden: boolean) =>
    request<{ ok: boolean; releaseId: number; hidden: boolean }>(
      `/api/releases/${releaseId}/hidden`,
      { method: 'PUT', body: JSON.stringify({ hidden }) }
    ),

  bulkUpdateReleaseVisibility: (payload: {
    mode: 'keep_selected' | 'hide_selected';
    selectedReleaseIds: number[];
    scopedReleaseIds?: number[];
  }) =>
    request<{ ok: boolean; visibleCount: number; hiddenCount: number }>(
      '/api/releases/visibility/bulk',
      { method: 'PUT', body: JSON.stringify(payload) }
    ),

  saveSongRating: (
    songId: number,
    rating: number | null,
    options?: { criteria?: RatingCriteria | null; reason?: string }
  ) =>
    request<{ songId: number; rating: number | null; criteria?: RatingCriteria | null; updatedAt: string }>(
      `/api/songs/${songId}/rating`,
      {
        method: 'PUT',
        body: JSON.stringify({
          rating,
          ...(options?.criteria !== undefined ? { criteria: options.criteria } : {}),
          ...(options?.reason ? { reason: options.reason } : {}),
        }),
      }
    ),

  bulkSaveSongRatings: (
    items: { songId: number; rating: number; rankOrder?: number | null }[],
    note?: string
  ) =>
    request<{ ok: boolean; count: number; updatedAt: string }>('/api/songs/ratings/bulk', {
      method: 'PUT',
      body: JSON.stringify({ items, note }),
    }),

  saveSongNote: (songId: number, note: string) =>
    request<{ songId: number; note: string; updatedAt: string }>(
      `/api/songs/${songId}/note`,
      { method: 'PUT', body: JSON.stringify({ note }) }
    ),

  saveReleaseRating: (
    releaseId: number,
    rating: number | null,
    options?: { criteria?: RatingCriteria | null; reason?: string }
  ) =>
    request<{ releaseId: number; rating: number | null; criteria?: RatingCriteria | null; updatedAt: string }>(
      `/api/releases/${releaseId}/rating`,
      {
        method: 'PUT',
        body: JSON.stringify({
          rating,
          ...(options?.criteria !== undefined ? { criteria: options.criteria } : {}),
          ...(options?.reason ? { reason: options.reason } : {}),
        }),
      }
    ),

  getRatingHistory: (targetType: 'song' | 'release', targetId: number) =>
    request<{ history: RatingHistoryItem[] }>(`/api/ratings/${targetType}/${targetId}/history`),

  getTags: () => request<{ tags: UserTag[] }>('/api/tags'),
  createTag: (name: string, color?: string) =>
    request<{ tag: UserTag }>('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    }),
  deleteTag: (tagId: number) =>
    request<{ ok: boolean }>(`/api/tags/${tagId}`, { method: 'DELETE' }),
  setRatingTags: (targetType: 'song' | 'release', targetId: number, tagIds: number[]) =>
    request<{ tags: UserTag[] }>(`/api/ratings/${targetType}/${targetId}/tags`, {
      method: 'PUT',
      body: JSON.stringify({ tagIds }),
    }),

  saveReleaseNote: (releaseId: number, note: string) =>
    request<{ releaseId: number; note: string; updatedAt: string }>(
      `/api/releases/${releaseId}/note`,
      { method: 'PUT', body: JSON.stringify({ note }) }
    ),

  getArtistNote: (artistId: number) =>
    request<{ artistId: number; note: string; updatedAt: string | null }>(
      `/api/artists/${artistId}/note`
    ),

  saveArtistNote: (artistId: number, note: string) =>
    request<{ artistId: number; note: string; updatedAt: string }>(
      `/api/artists/${artistId}/note`,
      { method: 'PUT', body: JSON.stringify({ note }) }
    ),

  setReleaseBestTrack: (releaseId: number, songId: number | null) =>
    request<{
      ok: boolean;
      releaseId: number;
      bestSongId: number | null;
      bestSongTitle: string | null;
      songRating?: number;
      updatedAt: string;
    }>(`/api/releases/${releaseId}/best-track`, {
      method: 'PUT',
      body: JSON.stringify({ songId }),
    }),

  reorderSongsByRating: (rating: number, orderedSongIds: number[]) =>
    request<{ ok: boolean; rating: number; orderedSongIds: number[] }>('/api/songs/reorder', {
      method: 'PUT',
      body: JSON.stringify({ rating, orderedSongIds }),
    }),

  getSettings: () =>
    request<{ hasSpotifyApi: boolean; spotifyClientIdMasked: string | null }>('/api/settings'),
  saveSpotifySettings: (clientId: string, clientSecret: string) =>
    request<{ ok: boolean; hasSpotifyApi: boolean; spotifyClientIdMasked?: string | null }>(
      '/api/settings/spotify',
      { method: 'PUT', body: JSON.stringify({ clientId, clientSecret }) }
    ),

  importCatalog: (artistId: number, format: 'json' | 'csv', data: string) =>
    request<{ ok: boolean; addedReleases: number; addedSongs: number; linkedTracks: number }>(
      '/api/import/catalog',
      { method: 'POST', body: JSON.stringify({ artistId, format, data }) }
    ),

  exportUserData: () => request<Record<string, unknown>>('/api/export/userdata'),

  importUserData: (payload: unknown) =>
    request<{ ok: boolean; restoredRatings: number; restoredNotes: number }>(
      '/api/import/userdata',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Presence & Admin Analytics
  sendPresence: (payload: { path: string; referrer?: string; event: 'pageview' | 'heartbeat' }) =>
    request<{ ok: boolean }>('/api/presence', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAdminSession: () =>
    request<{ unlocked: boolean; expiresAt: string | null }>('/api/admin/session'),
  unlockAdminPanel: (password: string) =>
    request<{ ok: boolean; unlocked: boolean; expiresAt: string }>('/api/admin/unlock', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  lockAdminPanel: () =>
    request<{ ok: boolean; unlocked: boolean }>('/api/admin/lock', { method: 'POST' }),
  getAdminAnalytics: () => request<AdminAnalyticsResponse>('/api/admin/analytics'),
  getAdminUserActivity: (userId: number) =>
    request<import('./types').AdminUserActivityDetailResponse>(
      `/api/admin/users/${userId}/activity`
    ),

  // Social, Friends & Privacy
  getSocialOverview: () => request<SocialOverviewResponse>('/api/social/overview'),
  searchUsers: (q: string) =>
    request<{ users: PublicUserCard[] }>(`/api/social/search?q=${encodeURIComponent(q)}`),
  followUser: (idOrSlug: number | string) =>
    request<{ ok: boolean; relationship: { iFollow: boolean; followsMe: boolean; isFriend: boolean } }>(
      `/api/social/follow/${encodeURIComponent(String(idOrSlug))}`,
      { method: 'POST' }
    ),
  unfollowUser: (idOrSlug: number | string) =>
    request<{ ok: boolean; relationship: { iFollow: boolean; followsMe: boolean; isFriend: boolean } }>(
      `/api/social/follow/${encodeURIComponent(String(idOrSlug))}`,
      { method: 'DELETE' }
    ),
  updatePrivacy: (payload: PrivacySettings) =>
    request<{ ok: boolean; privacy: PrivacySettings }>('/api/social/privacy', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getUserProfile: (idOrSlug: number | string) =>
    request<PublicUserProfileResponse>(
      `/api/social/users/${encodeURIComponent(String(idOrSlug))}`
    ),
  compareWithUser: (idOrSlug: number | string) =>
    request<UserCompareResponse>(
      `/api/social/users/${encodeURIComponent(String(idOrSlug))}/compare`
    ),
  getMyBadges: () => request<MyBadgesResponse>('/api/me/badges'),
  updateBadgeShowcase: (showcaseKeys: string[], showBadges: boolean) =>
    request<MyBadgesResponse>('/api/me/badges/showcase', {
      method: 'PUT',
      body: JSON.stringify({ showcaseKeys, showBadges }),
    }),
  getNotifications: () => request<NotificationsResponse>('/api/social/notifications'),
  markNotificationsRead: (id?: number) =>
    request<{ ok: boolean; unreadCount: number }>('/api/social/notifications/read', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    }),
  clearReadNotifications: () =>
    request<{ ok: boolean; deletedCount: number }>('/api/social/notifications/read', {
      method: 'DELETE',
    }),
  globalSearch: (q: string, type: SearchFilterTab = 'all') => {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set('q', q.trim());
    sp.set('type', type);
    return request<GlobalSearchResponse>(`/api/search?${sp.toString()}`);
  },

  // Stage 2: Rating reactions & comments
  getRatingInteractions: (ownerId: number, targetType: 'song' | 'release', targetId: number) =>
    request<RatingInteractionsResponse>(
      `/api/social/ratings/${ownerId}/${targetType}/${targetId}/interactions`
    ),
  reactToRating: (
    ownerId: number,
    targetType: 'song' | 'release',
    targetId: number,
    emoji: ReactionKey | null
  ) =>
    request<{ ok: boolean; reactions: ReactionSummary[] }>(
      `/api/social/ratings/${ownerId}/${targetType}/${targetId}/reaction`,
      {
        method: 'PUT',
        body: JSON.stringify({ emoji }),
      }
    ),
  createRatingComment: (
    ownerId: number,
    targetType: 'song' | 'release',
    targetId: number,
    content: string,
    replyToCommentId?: number | null
  ) =>
    request<{ ok: boolean; comment: RatingCommentDTO }>(
      `/api/social/ratings/${ownerId}/${targetType}/${targetId}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ content, replyToCommentId }),
      }
    ),
  updateRatingComment: (commentId: number, content: string) =>
    request<{ ok: boolean; comment: RatingCommentDTO }>(`/api/social/comments/${commentId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  deleteRatingComment: (commentId: number) =>
    request<{ ok: boolean }>(`/api/social/comments/${commentId}`, {
      method: 'DELETE',
    }),
  reactToComment: (commentId: number, emoji: ReactionKey | null) =>
    request<{ ok: boolean; reactions: ReactionSummary[] }>(
      `/api/social/comments/${commentId}/reaction`,
      {
        method: 'PUT',
        body: JSON.stringify({ emoji }),
      }
    ),

  // Stage 3: 1-on-1 Messenger
  getMessageUnreadCount: () => request<{ unreadCount: number }>('/api/messages/unread-count'),
  getConversations: () =>
    request<{ unreadTotal: number; conversations: ConversationSummaryDTO[] }>(
      '/api/messages/conversations'
    ),
  getConversationMessages: (peerId: number, beforeId?: number) => {
    const sp = new URLSearchParams();
    if (beforeId) sp.set('beforeId', String(beforeId));
    const qs = sp.toString();
    return request<{ messages: DirectMessageDTO[] }>(
      `/api/messages/conversations/${peerId}/messages${qs ? `?${qs}` : ''}`
    );
  },
  sendMessage: (
    peerId: number,
    payload: {
      body?: string;
      replyToMessageId?: number | null;
      sharedRating?: {
        targetType: 'song' | 'release';
        targetId: number;
        ownerId?: number;
      } | null;
    }
  ) =>
    request<{ ok: boolean; message: DirectMessageDTO }>(
      `/api/messages/conversations/${peerId}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  updateMessage: (messageId: number, body: string) =>
    request<{ ok: boolean; message: DirectMessageDTO }>(`/api/messages/messages/${messageId}`, {
      method: 'PUT',
      body: JSON.stringify({ body }),
    }),
  deleteMessage: (messageId: number) =>
    request<{ ok: boolean }>(`/api/messages/messages/${messageId}`, {
      method: 'DELETE',
    }),
  reactToMessage: (messageId: number, emoji: ReactionKey | null) =>
    request<{ ok: boolean; reactions: ReactionSummary[] }>(
      `/api/messages/messages/${messageId}/reaction`,
      {
        method: 'PUT',
        body: JSON.stringify({ emoji }),
      }
    ),
  markConversationRead: (peerId: number) =>
    request<{ ok: boolean; unreadTotal: number }>(
      `/api/messages/conversations/${peerId}/read`,
      { method: 'POST' }
    ),

  // Stage 5: Hybrid Player (YouTube <-> Spotify OAuth)
  resolveYoutube: (songId: number) =>
    request<{ youtubeId: string | null; cached: boolean }>(
      `/api/player/youtube/resolve/${songId}`,
      { method: 'POST' }
    ),
  setManualYoutube: (songId: number, urlOrId: string) =>
    request<{ ok: boolean; youtubeId: string | null }>(`/api/player/youtube/${songId}`, {
      method: 'PUT',
      body: JSON.stringify({ urlOrId }),
    }),
  getSpotifyOAuthStatus: () =>
    request<import('./types').SpotifyOAuthStatus>('/api/player/spotify/status'),
  getSpotifyOAuthToken: () =>
    request<{ accessToken: string; isPremium: boolean }>('/api/player/spotify/token'),
  disconnectSpotifyOAuth: () =>
    request<{ ok: boolean }>('/api/player/spotify/disconnect', { method: 'DELETE' }),

  // Media Uploads (Cloudinary)
  uploadAvatar: async (blob: Blob): Promise<{ ok: boolean; avatarUrl: string }> => {
    const res = await fetch('/api/media/avatar', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': blob.type || 'image/webp',
        'X-Requested-With': 'DiscographyTracker',
      },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Upload failed (${res.status})`);
    }
    return data as { ok: boolean; avatarUrl: string };
  },
  deleteAvatar: () =>
    request<{ ok: boolean }>('/api/media/avatar', { method: 'DELETE' }),

  // Stage 5: Search & Quick-Rate Standalone Tracks
  searchExternalTracks: (q: string) =>
    request<{ tracks: import('./types').ExternalTrackCandidate[] }>(
      `/api/tracks/search?q=${encodeURIComponent(q)}`
    ),
  quickRateTrack: (
    payload: import('./types').ExternalTrackCandidate & { rating: number; note?: string }
  ) =>
    request<{ ok: boolean; songId: number; artistId: number; rating: number; ratedAt: string }>(
      '/api/tracks/quick-rate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // Stage 5: Public stats
  getPublicStats: () => request<PublicStatsResponse>('/api/public/stats'),

  // Stage 6: Blocks & Moderation Reports
  getBlockedUsers: () => request<{ blocks: BlockedUserItem[] }>('/api/social/blocks'),
  blockUser: (idOrSlug: string | number) =>
    request<{ ok: boolean; blockedUserId: number }>(
      `/api/social/block/${encodeURIComponent(String(idOrSlug))}`,
      { method: 'POST' }
    ),
  unblockUser: (idOrSlug: string | number) =>
    request<{ ok: boolean }>(`/api/social/block/${encodeURIComponent(String(idOrSlug))}`, {
      method: 'DELETE',
    }),
  createReport: (payload: {
    targetUserId: number;
    targetType: 'user' | 'comment' | 'message';
    targetId?: number | null;
    reason: string;
  }) =>
    request<{ ok: boolean; reportId: number }>('/api/social/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAdminReports: () => request<{ reports: ContentReportItem[] }>('/api/admin/reports'),
  createAdminUserResetLink: (userId: number) =>
    request<{ resetPath: string; resetToken: string; expiresAt: string }>(
      `/api/admin/users/${userId}/reset-link`,
      { method: 'POST' }
    ),
  updateAdminReportStatus: (id: number, status: 'resolved' | 'dismissed') =>
    request<{ ok: boolean; id: number; status: 'resolved' | 'dismissed' }>(
      `/api/admin/reports/${id}`,
      { method: 'PUT', body: JSON.stringify({ status }) }
    ),
};

export function formatDuration(ms: number | null): string {
  if (!ms || ms <= 0) return '—:—';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
