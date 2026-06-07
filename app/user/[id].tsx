import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Image,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { supabase } from '../../supabase';

type ProfileRow = {
  id: string;
  username: string | null;
  avatar_path?: string | null;
  show_recomments_in_profile?: boolean | null;
};

type CommentRow = {
  id: string;
  content: string | null;
  created_at: string | null;
  thread_id: string;
  gif_url?: string | null;
};

type ThreadRow = {
  id: string;
  canonical_url: string;
  platform: string | null;
};

type RecommentItem = {
  id: string;
  content: string;
  created_at: string | null;
  thread_id: string;
  canonical_url: string;
  platform: string | null;
  gif_url?: string | null;
};

export default function PublicProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();

  const userId = typeof params.id === 'string' ? params.id : '';

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [likesCount, setLikesCount] = useState(0);
  const [recomments, setRecomments] = useState<RecommentItem[]>([]);
  const [error, setError] = useState('');

  const avatarUrl = useMemo(() => {
    if (!profile?.avatar_path) return '';
    const { data } = supabase.storage.from('avatars').getPublicUrl(profile.avatar_path);
    return data.publicUrl;
  }, [profile?.avatar_path]);

  const isRecommentsVisible = !!profile?.show_recomments_in_profile;

  useEffect(() => {
    if (!userId) {
      setError('Profil konnte nicht geladen werden.');
      setIsLoading(false);
      return;
    }

    loadProfileData();
  }, [userId]);

  async function loadProfileData(showRefreshing = false) {
    if (!userId) return;

    if (showRefreshing) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    setError('');

    try {
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('id, username, avatar_path, show_recomments_in_profile')
        .eq('id', userId)
        .maybeSingle();

      if (profileError) {
        setError('Profil konnte nicht geladen werden.');
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      setProfile((profileData as ProfileRow | null) ?? null);

      const { data: commentsData, error: commentsError } = await supabase
        .from('comments')
        .select('id, content, created_at, thread_id, gif_url')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (commentsError) {
        setError('ReComments konnten nicht geladen werden.');
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const commentRows = (commentsData ?? []) as CommentRow[];

      if (!commentRows.length) {
        setRecomments([]);
        setLikesCount(0);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const threadIds = Array.from(new Set(commentRows.map((item) => item.thread_id)));

      const { data: threadData, error: threadError } = await supabase
        .from('threads')
        .select('id, canonical_url, platform')
        .in('id', threadIds);

      if (threadError) {
        setError('Thread-Daten konnten nicht geladen werden.');
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const threadMap = new Map<string, ThreadRow>();
      (threadData ?? []).forEach((thread: ThreadRow) => {
        threadMap.set(thread.id, thread);
      });

      const mappedRecomments: RecommentItem[] = commentRows.map((comment) => {
        const thread = threadMap.get(comment.thread_id);
        const trimmedContent = (comment.content ?? '').trim();
        const displayContent =
          trimmedContent.length > 0
            ? trimmedContent
            : comment.gif_url
              ? 'GIF'
              : '';

        return {
          id: comment.id,
          content: displayContent,
          created_at: comment.created_at,
          thread_id: comment.thread_id,
          canonical_url: thread?.canonical_url ?? '',
          platform: thread?.platform ?? null,
          gif_url: comment.gif_url ?? null,
        };
      });

      setRecomments(mappedRecomments);

      const commentIds = commentRows.map((item) => item.id);

      const { count: totalLikes, error: likesError } = await supabase
        .from('comment_likes')
        .select('*', { count: 'exact', head: true })
        .in('comment_id', commentIds);

      if (likesError) {
        setLikesCount(0);
      } else {
        setLikesCount(totalLikes ?? 0);
      }

      setIsLoading(false);
      setIsRefreshing(false);
    } catch {
      setError('Es ist ein unerwarteter Fehler aufgetreten.');
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }

  function openRecomment(item: RecommentItem) {
    router.navigate({
      pathname: '/',
      params: {
        threadId: item.thread_id,
        highlightCommentId: item.id,
        incomingUrl: item.canonical_url,
        source: 'user-profile',
        ts: String(Date.now()),
      },
    });
  }

  function renderHeader() {
    const username = profile?.username?.trim() || 'Gelöschtes Profil';
    const handleBase =
      username === 'Gelöschtes Profil' ? 'geloeschtes_profil' : username.toLowerCase();
    const handle = `@${handleBase}`;
    const avatarInitial = (username[0] || 'G').toUpperCase();

    return (
      <View style={styles.headerWrap}>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Text style={styles.backText}>Zurück</Text>
          </Pressable>
        </View>

        <View style={styles.heroCard}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarPlaceholderText}>{avatarInitial}</Text>
            </View>
          )}

          <Text style={styles.username}>{username}</Text>
          <Text style={styles.handle}>{handle}</Text>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{recomments.length}</Text>
            <Text style={styles.statLabel}>ReComments</Text>
          </View>

          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{likesCount}</Text>
            <Text style={styles.statLabel}>Likes</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>ReComments</Text>
          <Text style={styles.sectionSubtitle}>
            {isRecommentsVisible
              ? 'Tippe auf einen Eintrag, um direkt zum Thread zu springen.'
              : 'Diese Person hat ihre ReComments im Profil ausgeblendet.'}
          </Text>
        </View>
      </View>
    );
  }

  function renderItem({ item }: { item: RecommentItem }) {
    return (
      <Pressable style={styles.commentCard} onPress={() => openRecomment(item)}>
        <View style={styles.commentTopRow}>
          <Text style={styles.commentPlatform}>
            {item.platform ? item.platform.toUpperCase() : 'THREAD'}
          </Text>

          {item.created_at ? (
            <Text style={styles.commentDate}>
              {new Date(item.created_at).toLocaleDateString('de-DE')}
            </Text>
          ) : null}
        </View>

        <Text style={styles.commentContent} numberOfLines={4}>
          {item.content || ' '}
        </Text>

        {item.canonical_url ? (
          <Text style={styles.commentLink} numberOfLines={1}>
            {item.canonical_url}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>Profil wird geladen ...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isRecommentsVisible ? (
        <FlatList
          data={recomments}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>Noch keine ReComments</Text>
              <Text style={styles.emptyText}>
                Diese Person hat noch nichts geschrieben.
              </Text>
            </View>
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadProfileData(true)}
            />
          }
        />
      ) : (
        <FlatList
          data={[]}
          keyExtractor={(_, index) => String(index)}
          renderItem={null}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={
            <View style={styles.privateCard}>
              <Text style={styles.privateTitle}>ReComments privat</Text>
              <Text style={styles.privateText}>
                Dieser Nutzer hat seine ReComments im Profil ausgeblendet.
              </Text>
            </View>
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadProfileData(true)}
            />
          }
        />
      )}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f6f7f9',
  },
  listContent: {
    padding: 18,
    paddingBottom: 32,
    flexGrow: 1,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#f6f7f9',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: '#4b5563',
  },
  headerWrap: {
    marginBottom: 10,
  },
  topBar: {
    marginBottom: 12,
  },
  backText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111111',
  },
  heroCard: {
    backgroundColor: '#ffffff',
    borderRadius: 28,
    paddingVertical: 26,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  avatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: '#e5e7eb',
  },
  avatarPlaceholder: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPlaceholderText: {
    color: '#ffffff',
    fontSize: 38,
    fontWeight: '700',
  },
  username: {
    marginTop: 14,
    fontSize: 24,
    fontWeight: '700',
    color: '#111111',
  },
  handle: {
    marginTop: 4,
    fontSize: 15,
    color: '#6b7280',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
    marginBottom: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 22,
    paddingVertical: 18,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 24,
    fontWeight: '700',
    color: '#111111',
  },
  statLabel: {
    marginTop: 6,
    fontSize: 13,
    color: '#6b7280',
    fontWeight: '600',
  },
  sectionHeader: {
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111111',
  },
  sectionSubtitle: {
    marginTop: 4,
    fontSize: 14,
    lineHeight: 20,
    color: '#6b7280',
  },
  commentCard: {
    backgroundColor: '#ffffff',
    borderRadius: 22,
    padding: 16,
    marginBottom: 12,
  },
  commentTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  commentPlatform: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563eb',
    letterSpacing: 0.5,
  },
  commentDate: {
    fontSize: 12,
    color: '#9ca3af',
    fontWeight: '600',
  },
  commentContent: {
    fontSize: 15,
    lineHeight: 22,
    color: '#111111',
    marginBottom: 10,
  },
  commentLink: {
    fontSize: 13,
    color: '#6b7280',
  },
  emptyState: {
    backgroundColor: '#ffffff',
    borderRadius: 22,
    padding: 22,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111111',
  },
  emptyText: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
    color: '#6b7280',
  },
  privateCard: {
    backgroundColor: '#ffffff',
    borderRadius: 22,
    padding: 22,
    alignItems: 'center',
  },
  privateTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111111',
  },
  privateText: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
    color: '#6b7280',
  },
  errorText: {
    position: 'absolute',
    left: 18,
    right: 18,
    bottom: 14,
    textAlign: 'center',
    color: '#d11a2a',
    fontSize: 14,
    lineHeight: 20,
  },
});