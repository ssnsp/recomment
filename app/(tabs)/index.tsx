import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GIPHY_API_KEY } from '../../lib/giphy';
import { supabase } from '../../supabase';

type ThreadRow = {
  id: string;
  thread_key: string;
  canonical_url: string;
  platform: string | null;
  user_id?: string | null;
};

type CommentRow = {
  id: string;
  content: string;
  user_id: string | null;
  created_at?: string | null;
  parent_comment_id?: string | null;
  image_path?: string | null;
  gif_url?: string | null;
};

type ProfileRow = {
  id: string;
  username: string | null;
  avatar_path?: string | null;
};

type CommentLikeRow = {
  id: string;
  comment_id: string;
  user_id: string;
};

type CommentItem = {
  id: string;
  content: string;
  user_id: string | null;
  username: string;
  avatar_path?: string | null;
  avatar_url?: string | null;
  created_at?: string | null;
  parent_comment_id?: string | null;
  image_path?: string | null;
  image_url?: string | null;
  gif_url?: string | null;
  isOwnComment: boolean;
  likeCount: number;
  isLiked: boolean;
};

type ReplyTarget = {
  commentId: string;
  username: string;
} | null;

type SelectedImage = {
  uri: string;
  mimeType?: string | null;
  fileName?: string | null;
} | null;

type SelectedGif = {
  url: string;
  previewUrl: string;
} | null;

type GiphyGif = {
  id: string;
  previewUrl: string;
  originalUrl: string;
};

export default function HomeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    incomingUrl?: string;
    highlightCommentId?: string;
  }>();

  const inputRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const gifSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commentPositionsRef = useRef<Record<string, number>>({});
  const handledHighlightRef = useRef<string | null>(null);
  const commentsChannelRef = useRef<any>(null);

  const [threadId, setThreadId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [isSendingComment, setIsSendingComment] = useState(false);
  const [isPickingImage, setIsPickingImage] = useState(false);

  const [commentInput, setCommentInput] = useState('');
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget>(null);
  const [selectedImage, setSelectedImage] = useState<SelectedImage>(null);
  const [selectedGif, setSelectedGif] = useState<SelectedGif>(null);

  const [gifPickerVisible, setGifPickerVisible] = useState(false);
  const [gifQuery, setGifQuery] = useState('');
  const [gifResults, setGifResults] = useState<GiphyGif[]>([]);
  const [isLoadingGifs, setIsLoadingGifs] = useState(false);

  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);

  useEffect(() => {
    loadCurrentUser();
  }, []);

  useEffect(() => {
    return () => {
      if (gifSearchTimeoutRef.current) {
        clearTimeout(gifSearchTimeoutRef.current);
      }

      if (commentsChannelRef.current) {
        supabase.removeChannel(commentsChannelRef.current);
        commentsChannelRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const targetId =
      typeof params.highlightCommentId === 'string'
        ? params.highlightCommentId
        : '';

    if (!targetId) {
      handledHighlightRef.current = null;
      return;
    }

    if (handledHighlightRef.current !== targetId) {
      handledHighlightRef.current = null;
    }
  }, [params.highlightCommentId]);

  useEffect(() => {
    const targetId =
      typeof params.highlightCommentId === 'string'
        ? params.highlightCommentId
        : '';

    if (!targetId || comments.length === 0) return;
    if (handledHighlightRef.current === targetId) return;

    const hasTargetComment = comments.some((comment) => comment.id === targetId);
    if (!hasTargetComment) return;

    const timer = setTimeout(() => {
      scrollToComment(targetId);
      handledHighlightRef.current = targetId;
    }, 350);

    return () => clearTimeout(timer);
  }, [params.highlightCommentId, comments]);

  useEffect(() => {
    commentPositionsRef.current = {};
  }, [threadId]);

  function setCommentLayout(commentId: string, event: LayoutChangeEvent) {
    commentPositionsRef.current[commentId] = event.nativeEvent.layout.y;
  }

  function scrollToComment(commentId: string) {
    const y = commentPositionsRef.current[commentId];
    if (typeof y !== 'number') return;

    scrollViewRef.current?.scrollTo({
      y: Math.max(0, y - 120),
      animated: true,
    });

    setHighlightedCommentId(commentId);

    setTimeout(() => {
      setHighlightedCommentId((current) =>
        current === commentId ? null : current
      );
    }, 2200);
  }

  async function loadCurrentUser() {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    setCurrentUserId(user?.id ?? null);
  }

  function detectPlatform(hostname: string) {
    if (hostname.includes('tiktok.com')) return 'TikTok';
    if (hostname.includes('instagram.com')) return 'Instagram';
    if (hostname.includes('youtube.com') || hostname.includes('youtu.be')) {
      return 'YouTube';
    }
    return '';
  }

  function normalizeLink(rawLink: string) {
    const url = new URL(rawLink);

    let hostname = url.hostname.toLowerCase();
    hostname = hostname.replace(/^www\./, '');

    const pathname = url.pathname.replace(/\/+$/, '');

    if (hostname === 'youtube.com' || hostname === 'm.youtube.com') {
      const videoId = url.searchParams.get('v');
      if (videoId) {
        return `${url.protocol}//youtube.com/watch?v=${videoId}`;
      }
    }

    if (hostname === 'youtu.be') {
      const shortId = pathname.replace('/', '');
      return `${url.protocol}//youtube.com/watch?v=${shortId}`;
    }

    return `${url.protocol}//${hostname}${pathname}`;
  }

  function createThreadKey(link: string) {
    let hash = 0;

    for (let i = 0; i < link.length; i++) {
      const char = link.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0;
    }

    return `thread_${Math.abs(hash)}`;
  }

  function parseSupabaseDate(dateString?: string | null) {
    if (!dateString) return null;

    const normalized = dateString.trim();
    if (!normalized) return null;

    const hasTimezone =
      normalized.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(normalized);

    const safeValue = hasTimezone ? normalized : `${normalized}Z`;
    const parsed = new Date(safeValue);

    if (Number.isNaN(parsed.getTime())) return null;
    return parsed;
  }

  function formatRelativeTime(dateString?: string | null) {
    const parsedDate = parseSupabaseDate(dateString);

    if (!parsedDate) return 'gerade eben';

    const createdAt = parsedDate.getTime();
    const now = Date.now();
    const diffMs = Math.max(0, now - createdAt);
    const diffMinutes = Math.floor(diffMs / 60000);

    if (diffMinutes < 1) return 'gerade eben';
    if (diffMinutes < 60) return `${diffMinutes} min`;

    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} h`;

    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays} d`;

    const diffWeeks = Math.floor(diffDays / 7);
    if (diffWeeks < 5) return `${diffWeeks} Wo`;

    const diffMonths = Math.floor(diffDays / 30);
    if (diffMonths < 12) return `${diffMonths} Mon`;

    const diffYears = Math.floor(diffDays / 365);
    return `${diffYears} J`;
  }

  function getTimestamp(dateString?: string | null) {
    const parsedDate = parseSupabaseDate(dateString);
    return parsedDate ? parsedDate.getTime() : 0;
  }

  function getPublicImageUrl(imagePath?: string | null) {
    if (!imagePath) return null;
    const { data } = supabase.storage.from('comment-images').getPublicUrl(imagePath);
    return data.publicUrl;
  }

  function getPublicAvatarUrl(avatarPath?: string | null) {
    if (!avatarPath) return null;
    const { data } = supabase.storage.from('avatars').getPublicUrl(avatarPath);
    return data.publicUrl;
  }

  async function enrichComments(rawComments: CommentRow[]) {
    const userIds = Array.from(
      new Set(rawComments.map((comment) => comment.user_id).filter(Boolean))
    ) as string[];

    const commentIds = rawComments.map((comment) => comment.id);

    let profileMap = new Map<string, ProfileRow>();
    let likeCountMap = new Map<string, number>();
    const likedCommentIds = new Set<string>();

    if (userIds.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, avatar_path')
        .in('id', userIds);

      if (profiles) {
        profileMap = new Map(
          (profiles as ProfileRow[]).map((profile) => [profile.id, profile])
        );
      }
    }

    if (commentIds.length > 0) {
      const { data: likesData, error: likesError } = await supabase
        .from('comment_likes')
        .select('id, comment_id, user_id')
        .in('comment_id', commentIds);

      if (!likesError && likesData) {
        for (const like of likesData as CommentLikeRow[]) {
          likeCountMap.set(like.comment_id, (likeCountMap.get(like.comment_id) ?? 0) + 1);

          if (currentUserId && like.user_id === currentUserId) {
            likedCommentIds.add(like.comment_id);
          }
        }
      }
    }

    const mappedComments: CommentItem[] = rawComments.map((comment) => {
      const profile = comment.user_id ? profileMap.get(comment.user_id) : null;
      const username =
        profile?.username?.trim() ||
        (comment.user_id ? 'Gelöschtes Profil' : 'Gelöschtes Profil');

      return {
        id: comment.id,
        content: comment.content,
        user_id: comment.user_id,
        username,
        avatar_path: profile?.avatar_path ?? null,
        avatar_url: getPublicAvatarUrl(profile?.avatar_path ?? null),
        created_at: comment.created_at ?? null,
        parent_comment_id: comment.parent_comment_id ?? null,
        image_path: comment.image_path ?? null,
        image_url: getPublicImageUrl(comment.image_path ?? null),
        gif_url: comment.gif_url ?? null,
        isOwnComment: !!currentUserId && comment.user_id === currentUserId,
        likeCount: likeCountMap.get(comment.id) ?? 0,
        isLiked: likedCommentIds.has(comment.id),
      };
    });

    setComments(mappedComments);
  }

  async function loadComments(currentThreadId: string) {
    const { data, error: commentsError } = await supabase
      .from('comments')
      .select('id, content, user_id, created_at, parent_comment_id, image_path, gif_url')
      .eq('thread_id', currentThreadId)
      .order('created_at', { ascending: true });

    if (commentsError) {
      setError(`Kommentare konnten nicht geladen werden: ${commentsError.message}`);
      return;
    }

    await enrichComments((data ?? []) as CommentRow[]);
  }

  useEffect(() => {
    if (!threadId) return;

    const currentThreadId = threadId;
    let isCancelled = false;

    async function setupRealtime() {
      if (commentsChannelRef.current) {
        await supabase.removeChannel(commentsChannelRef.current);
        commentsChannelRef.current = null;
      }

      if (isCancelled) return;

      const channelName = `comments-${currentThreadId}-${Date.now()}`;

      const nextChannel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'comments',
            filter: `thread_id=eq.${currentThreadId}`,
          },
          async () => {
            await loadComments(currentThreadId);
          }
        );

      nextChannel.subscribe();
      commentsChannelRef.current = nextChannel;
    }

    void setupRealtime();

    return () => {
      isCancelled = true;

      if (commentsChannelRef.current) {
        supabase.removeChannel(commentsChannelRef.current);
        commentsChannelRef.current = null;
      }
    };
  }, [threadId]);

  async function openLink(rawLink: string) {
    setError('');
    setIsLoadingThread(true);

    const trimmed = rawLink.trim();

    if (!trimmed.startsWith('http')) {
      setError('Bitte teile einen gültigen TikTok-, Instagram- oder YouTube-Link.');
      setIsLoadingThread(false);
      return;
    }

    let url: URL;

    try {
      url = new URL(trimmed);
    } catch {
      setError('Der geteilte Link ist ungültig.');
      setIsLoadingThread(false);
      return;
    }

    const detectedPlatform = detectPlatform(url.hostname.toLowerCase());

    if (!detectedPlatform) {
      setError('Aktuell werden nur TikTok, Instagram und YouTube unterstützt.');
      setIsLoadingThread(false);
      return;
    }

    const cleanLink = normalizeLink(trimmed);
    const threadKey = createThreadKey(cleanLink);

    const { data: existing, error: existingError } = await supabase
      .from('threads')
      .select('*')
      .eq('thread_key', threadKey)
      .maybeSingle<ThreadRow>();

    if (existingError) {
      setError(`Thread konnte nicht geladen werden: ${existingError.message}`);
      setIsLoadingThread(false);
      return;
    }

    if (existing) {
      handledHighlightRef.current = null;
      setThreadId(existing.id);
      await loadComments(existing.id);
      setIsLoadingThread(false);
      return;
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { data: created, error: createdError } = await supabase
      .from('threads')
      .insert({
        thread_key: threadKey,
        canonical_url: cleanLink,
        platform: detectedPlatform,
        user_id: user?.id ?? null,
      })
      .select()
      .single<ThreadRow>();

    if (createdError) {
      setError(`Thread konnte nicht erstellt werden: ${createdError.message}`);
      setIsLoadingThread(false);
      return;
    }

    if (created) {
      handledHighlightRef.current = null;
      setThreadId(created.id);
      setComments([]);
    }

    setIsLoadingThread(false);
  }

  useEffect(() => {
    const incomingUrl =
      typeof params.incomingUrl === 'string' ? params.incomingUrl : '';

    if (!incomingUrl || !currentUserId) return;

    openLink(incomingUrl);
  }, [params.incomingUrl, currentUserId]);

  function focusComposer() {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }

  function startReply(comment: CommentItem) {
    const targetCommentId = comment.parent_comment_id ?? comment.id;

    setReplyTarget({
      commentId: targetCommentId,
      username: comment.username,
    });

    focusComposer();
  }

  function cancelReply() {
    setReplyTarget(null);
  }

  function openUserProfile(userId?: string | null) {
    if (!userId) return;

    router.push({
      pathname: '/user/[id]',
      params: {
        id: userId,
      },
    });
  }

  async function pickImage() {
    setError('');
    setIsPickingImage(true);

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        setError('Bitte erlaube den Zugriff auf deine Galerie.');
        setIsPickingImage(false);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
        selectionLimit: 1,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        setIsPickingImage(false);
        return;
      }

      const asset = result.assets[0];

      if (!asset.uri) {
        setError('Bild konnte nicht geladen werden.');
        setIsPickingImage(false);
        return;
      }

      setSelectedImage({
        uri: asset.uri,
        mimeType: asset.mimeType ?? 'image/jpeg',
        fileName: asset.fileName ?? null,
      });
      setSelectedGif(null);

      focusComposer();
      setIsPickingImage(false);
    } catch {
      setError('Bild konnte nicht ausgewählt werden.');
      setIsPickingImage(false);
    }
  }

  function removeSelectedImage() {
    setSelectedImage(null);
  }

  function removeSelectedGif() {
    setSelectedGif(null);
  }

  async function fetchTrendingGifs() {
    setIsLoadingGifs(true);
    setError('');

    try {
      const response = await fetch(
        `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(
          GIPHY_API_KEY
        )}&limit=24&rating=pg-13`
      );

      const json = await response.json();

      const nextResults: GiphyGif[] = Array.isArray(json?.data)
        ? json.data.map((item: any) => ({
            id: item.id,
            previewUrl:
              item.images?.fixed_width_small_still?.url ||
              item.images?.fixed_width_still?.url ||
              item.images?.preview_gif?.url ||
              item.images?.fixed_height_small?.url,
            originalUrl:
              item.images?.fixed_height?.url ||
              item.images?.original?.url ||
              item.images?.downsized?.url,
          }))
        : [];

      setGifResults(nextResults.filter((item) => item.previewUrl && item.originalUrl));
    } catch {
      setError('GIFs konnten nicht geladen werden.');
    } finally {
      setIsLoadingGifs(false);
    }
  }

  async function searchGifs(query: string) {
    const trimmed = query.trim();

    if (!trimmed) {
      await fetchTrendingGifs();
      return;
    }

    setIsLoadingGifs(true);
    setError('');

    try {
      const response = await fetch(
        `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(
          GIPHY_API_KEY
        )}&q=${encodeURIComponent(trimmed)}&limit=24&offset=0&rating=pg-13&lang=de`
      );

      const json = await response.json();

      const nextResults: GiphyGif[] = Array.isArray(json?.data)
        ? json.data.map((item: any) => ({
            id: item.id,
            previewUrl:
              item.images?.fixed_width_small_still?.url ||
              item.images?.fixed_width_still?.url ||
              item.images?.preview_gif?.url ||
              item.images?.fixed_height_small?.url,
            originalUrl:
              item.images?.fixed_height?.url ||
              item.images?.original?.url ||
              item.images?.downsized?.url,
          }))
        : [];

      setGifResults(nextResults.filter((item) => item.previewUrl && item.originalUrl));
    } catch {
      setError('GIF-Suche fehlgeschlagen.');
    } finally {
      setIsLoadingGifs(false);
    }
  }

  function openGifPicker() {
    setGifPickerVisible(true);
    setGifQuery('');
    void fetchTrendingGifs();
  }

  function handleGifQueryChange(value: string) {
    setGifQuery(value);

    if (gifSearchTimeoutRef.current) {
      clearTimeout(gifSearchTimeoutRef.current);
    }

    gifSearchTimeoutRef.current = setTimeout(() => {
      void searchGifs(value);
    }, 350);
  }

  function chooseGif(gif: GiphyGif) {
    setSelectedGif({
      url: gif.originalUrl,
      previewUrl: gif.previewUrl,
    });
    setSelectedImage(null);
    setGifPickerVisible(false);
    focusComposer();
  }

  async function uploadSelectedImage(userId: string) {
    if (!selectedImage) return null;

    const arrayBuffer = await fetch(selectedImage.uri).then((res) => res.arrayBuffer());

    const fileExtFromName = selectedImage.fileName?.split('.').pop()?.toLowerCase();
    const mimeFallback =
      selectedImage.mimeType === 'image/png'
        ? 'png'
        : selectedImage.mimeType === 'image/webp'
          ? 'webp'
          : 'jpg';

    const fileExt = fileExtFromName || mimeFallback;
    const filePath = `${userId}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('comment-images')
      .upload(filePath, arrayBuffer, {
        contentType: selectedImage.mimeType ?? 'image/jpeg',
        upsert: false,
      });

    if (uploadError) {
      throw uploadError;
    }

    return filePath;
  }

  async function handleAddComment() {
    if (!threadId) return;

    const trimmed = commentInput.trim();

    if (!trimmed && !selectedImage && !selectedGif) {
      setError('Bitte schreibe etwas oder füge ein Bild oder GIF hinzu.');
      return;
    }

    setError('');
    setIsSendingComment(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setError('Du musst eingeloggt sein.');
      setIsSendingComment(false);
      return;
    }

    try {
      let uploadedImagePath: string | null = null;

      if (selectedImage) {
        uploadedImagePath = await uploadSelectedImage(user.id);
      }

      const payload = {
        thread_id: threadId,
        content: trimmed,
        user_id: user.id,
        parent_comment_id: replyTarget?.commentId ?? null,
        image_path: uploadedImagePath,
        gif_url: selectedGif?.url ?? null,
      };

      const { error: insertError } = await supabase.from('comments').insert(payload);

      if (insertError) {
        setError(`Kommentar konnte nicht gesendet werden: ${insertError.message}`);
        setIsSendingComment(false);
        return;
      }

      setCommentInput('');
      setReplyTarget(null);
      setSelectedImage(null);
      setSelectedGif(null);
      setIsSendingComment(false);
      Keyboard.dismiss();
    } catch (uploadError: any) {
      setError(
        `Bild, GIF oder Kommentar konnte nicht gesendet werden: ${
          uploadError?.message ?? 'Unbekannter Fehler'
        }`
      );
      setIsSendingComment(false);
    }
  }

  async function deleteComment(comment: CommentItem) {
    const previousComments = comments;

    setComments((currentComments) =>
      currentComments.filter(
        (item) => item.id !== comment.id && item.parent_comment_id !== comment.id
      )
    );

    const { error: deleteError } = await supabase
      .from('comments')
      .delete()
      .eq('id', comment.id)
      .eq('user_id', currentUserId);

    if (deleteError) {
      setComments(previousComments);
      setError(`Kommentar konnte nicht gelöscht werden: ${deleteError.message}`);
      return;
    }

    if (comment.image_path) {
      await supabase.storage.from('comment-images').remove([comment.image_path]);
    }

    if (replyTarget?.commentId === comment.id) {
      setReplyTarget(null);
    }
  }

  async function copyCommentText(content: string) {
    await Clipboard.setStringAsync(content);
  }

  function showOwnCommentActions(comment: CommentItem) {
    if (!comment.isOwnComment) return;

    Alert.alert('Kommentar', 'Was möchtest du tun?', [
      {
        text: 'Kopieren',
        onPress: async () => {
          await copyCommentText(comment.content);
        },
      },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: () => {
          Alert.alert(
            'Kommentar löschen?',
            'Dieser Kommentar wird dauerhaft gelöscht.',
            [
              { text: 'Abbrechen', style: 'cancel' },
              {
                text: 'Löschen',
                style: 'destructive',
                onPress: () => {
                  void deleteComment(comment);
                },
              },
            ]
          );
        },
      },
      {
        text: 'Abbrechen',
        style: 'cancel',
      },
    ]);
  }

  async function handleToggleLike(commentId: string, isLiked: boolean) {
    if (!currentUserId) {
      setError('Du musst eingeloggt sein.');
      return;
    }

    setError('');

    const previousComments = comments;

    setComments((currentComments) =>
      currentComments.map((comment) => {
        if (comment.id !== commentId) return comment;

        return {
          ...comment,
          isLiked: !isLiked,
          likeCount: isLiked
            ? Math.max(0, comment.likeCount - 1)
            : comment.likeCount + 1,
        };
      })
    );

    try {
      if (isLiked) {
        const { error: deleteError } = await supabase
          .from('comment_likes')
          .delete()
          .eq('comment_id', commentId)
          .eq('user_id', currentUserId);

        if (deleteError) {
          setComments(previousComments);
          setError(`Like konnte nicht entfernt werden: ${deleteError.message}`);
        }

        return;
      }

      const { error: insertError } = await supabase.from('comment_likes').insert({
        comment_id: commentId,
        user_id: currentUserId,
      });

      if (insertError) {
        setComments(previousComments);
        setError(`Like konnte nicht gespeichert werden: ${insertError.message}`);
      }
    } catch {
      setComments(previousComments);
      setError('Beim Liken ist ein Fehler aufgetreten.');
    }
  }

  const topLevelComments = useMemo(() => {
    return comments
      .filter((comment) => !comment.parent_comment_id)
      .sort((a, b) => getTimestamp(b.created_at) - getTimestamp(a.created_at));
  }, [comments]);

  function getReplies(parentCommentId: string) {
    return comments
      .filter((comment) => comment.parent_comment_id === parentCommentId)
      .sort((a, b) => getTimestamp(a.created_at) - getTimestamp(b.created_at));
  }

  const headerText = useMemo(() => {
    if (isLoadingThread) return 'Kommentarraum wird geladen...';
    if (threadId) return `${comments.length} Kommentare`;
    return 'Teile ein Video mit ReComment, um die Diskussion zu sehen.';
  }, [isLoadingThread, threadId, comments.length]);

  function isHighlighted(commentId: string) {
    return highlightedCommentId === commentId;
  }

  function renderAvatar(
    username: string,
    avatarUrl?: string | null,
    isOwnComment?: boolean,
    isReply?: boolean
  ) {
    const initial = (username.trim().charAt(0) || 'G').toUpperCase();

    if (avatarUrl) {
      return (
        <Image
          source={{ uri: avatarUrl }}
          style={isReply ? styles.replyAvatarImage : styles.avatarImage}
          resizeMode="cover"
        />
      );
    }

    return (
      <View
        style={[
          isReply ? styles.replyAvatar : styles.avatar,
          isOwnComment ? styles.avatarOwn : null,
        ]}>
        <Text style={isReply ? styles.replyAvatarText : styles.avatarText}>
          {initial}
        </Text>
      </View>
    );
  }

  return (
    <>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}>
        <View style={styles.screen}>
          <ScrollView
            ref={scrollViewRef}
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.header}>
              <Text style={styles.title}>ReComment</Text>
              <Text style={styles.subtitle}>{headerText}</Text>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {!threadId && !isLoadingThread ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>Noch kein Video geöffnet</Text>
                <Text style={styles.emptyText}>
                  Teile ein Video aus TikTok, Instagram oder YouTube direkt mit ReComment.
                </Text>
              </View>
            ) : null}

            {threadId ? (
              <View style={styles.commentsSection}>
                {topLevelComments.length === 0 ? (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyTitle}>Noch keine Kommentare</Text>
                    <Text style={styles.emptyText}>Sei der Erste, der etwas schreibt.</Text>
                  </View>
                ) : (
                  topLevelComments.map((comment, index) => {
                    const replies = getReplies(comment.id);

                    return (
                      <View
                        key={comment.id}
                        onLayout={(event) => setCommentLayout(comment.id, event)}
                        style={[
                          styles.commentBlock,
                          isHighlighted(comment.id) ? styles.highlightBlock : null,
                        ]}>
                        <View style={styles.commentRow}>
                          <Pressable
                            onPress={() => openUserProfile(comment.user_id)}
                            disabled={!comment.user_id}
                            style={styles.profileTapArea}>
                            {renderAvatar(
                              comment.username,
                              comment.avatar_url,
                              comment.isOwnComment,
                              false
                            )}
                          </Pressable>

                          <Pressable
                            style={styles.commentMain}
                            onLongPress={() => showOwnCommentActions(comment)}
                            delayLongPress={280}>
                            <View style={styles.commentTopLine}>
                              <Pressable
                                onPress={() => openUserProfile(comment.user_id)}
                                disabled={!comment.user_id}>
                                <Text
                                  style={[
                                    styles.username,
                                    comment.isOwnComment ? styles.usernameOwn : null,
                                  ]}>
                                  {comment.username}
                                </Text>
                              </Pressable>
                              <Text style={styles.metaDot}>·</Text>
                              <Text style={styles.timeText}>
                                {formatRelativeTime(comment.created_at)}
                              </Text>
                            </View>

                            {!!comment.content ? (
                              <Text style={styles.commentBody}>{comment.content}</Text>
                            ) : null}

                            {comment.image_url ? (
                              <Image
                                source={{ uri: comment.image_url }}
                                style={styles.commentImage}
                                resizeMode="cover"
                              />
                            ) : null}

                            {comment.gif_url ? (
                              <Image
                                source={{ uri: comment.gif_url }}
                                style={styles.commentGif}
                                resizeMode="cover"
                              />
                            ) : null}

                            <View style={styles.commentMeta}>
                              <Pressable onPress={() => startReply(comment)}>
                                <Text style={styles.metaText}>Antworten</Text>
                              </Pressable>
                            </View>
                          </Pressable>

                          <View style={styles.commentActions}>
                            <Pressable
                              style={styles.likeButton}
                              onPress={() => handleToggleLike(comment.id, comment.isLiked)}>
                              <Text
                                style={[
                                  styles.likeIcon,
                                  comment.isLiked ? styles.likeIconActive : null,
                                ]}>
                                {comment.isLiked ? '♥' : '♡'}
                              </Text>
                            </Pressable>
                            <Text
                              style={[
                                styles.likeCount,
                                comment.isLiked ? styles.likeCountActive : null,
                              ]}>
                              {comment.likeCount}
                            </Text>
                          </View>
                        </View>

                        {replies.length > 0 ? (
                          <View style={styles.repliesWrap}>
                            {replies.map((reply) => (
                              <View
                                key={reply.id}
                                onLayout={(event) => setCommentLayout(reply.id, event)}
                                style={[
                                  styles.replyOuter,
                                  isHighlighted(reply.id) ? styles.highlightBlock : null,
                                ]}>
                                <View style={styles.replyRow}>
                                  <Pressable
                                    onPress={() => openUserProfile(reply.user_id)}
                                    disabled={!reply.user_id}
                                    style={styles.profileTapArea}>
                                    {renderAvatar(
                                      reply.username,
                                      reply.avatar_url,
                                      reply.isOwnComment,
                                      true
                                    )}
                                  </Pressable>

                                  <Pressable
                                    style={styles.replyMain}
                                    onLongPress={() => showOwnCommentActions(reply)}
                                    delayLongPress={280}>
                                    <View style={styles.commentTopLine}>
                                      <Pressable
                                        onPress={() => openUserProfile(reply.user_id)}
                                        disabled={!reply.user_id}>
                                        <Text
                                          style={[
                                            styles.replyUsername,
                                            reply.isOwnComment ? styles.usernameOwn : null,
                                          ]}>
                                          {reply.username}
                                        </Text>
                                      </Pressable>
                                      <Text style={styles.metaDot}>·</Text>
                                      <Text style={styles.timeText}>
                                        {formatRelativeTime(reply.created_at)}
                                      </Text>
                                    </View>

                                    {!!reply.content ? (
                                      <Text style={styles.replyBody}>{reply.content}</Text>
                                    ) : null}

                                    {reply.image_url ? (
                                      <Image
                                        source={{ uri: reply.image_url }}
                                        style={styles.replyImage}
                                        resizeMode="cover"
                                      />
                                    ) : null}

                                    {reply.gif_url ? (
                                      <Image
                                        source={{ uri: reply.gif_url }}
                                        style={styles.replyGif}
                                        resizeMode="cover"
                                      />
                                    ) : null}

                                    <View style={styles.commentMeta}>
                                      <Pressable onPress={() => startReply(reply)}>
                                        <Text style={styles.metaText}>Antworten</Text>
                                      </Pressable>
                                    </View>
                                  </Pressable>

                                  <View style={styles.commentActions}>
                                    <Pressable
                                      style={styles.likeButton}
                                      onPress={() =>
                                        handleToggleLike(reply.id, reply.isLiked)
                                      }>
                                      <Text
                                        style={[
                                          styles.likeIcon,
                                          reply.isLiked ? styles.likeIconActive : null,
                                        ]}>
                                        {reply.isLiked ? '♥' : '♡'}
                                      </Text>
                                    </Pressable>
                                    <Text
                                      style={[
                                        styles.likeCount,
                                        reply.isLiked ? styles.likeCountActive : null,
                                      ]}>
                                      {reply.likeCount}
                                    </Text>
                                  </View>
                                </View>
                              </View>
                            ))}
                          </View>
                        ) : null}

                        {index !== topLevelComments.length - 1 ? (
                          <View style={styles.divider} />
                        ) : null}
                      </View>
                    );
                  })
                )}
              </View>
            ) : null}
          </ScrollView>

          {threadId ? (
            <View style={styles.composerShell}>
              {replyTarget ? (
                <View style={styles.replyBanner}>
                  <Text style={styles.replyBannerText}>
                    Antwort an @{replyTarget.username}
                  </Text>

                  <Pressable onPress={cancelReply}>
                    <Text style={styles.replyBannerCancel}>Abbrechen</Text>
                  </Pressable>
                </View>
              ) : null}

              <View style={styles.composerRow}>
                <View style={styles.inputWrap}>
                  <TextInput
                    ref={inputRef}
                    style={styles.composerInput}
                    placeholder={
                      replyTarget
                        ? `Antwort an @${replyTarget.username}...`
                        : 'Schreibe einen Kommentar...'
                    }
                    value={commentInput}
                    onChangeText={setCommentInput}
                    placeholderTextColor="#8a8a8a"
                    multiline
                    textAlignVertical="top"
                    returnKeyType="default"
                    blurOnSubmit={false}
                  />

                  <View style={styles.inputActions}>
                    <Pressable
                      style={[
                        styles.inlineActionButton,
                        isPickingImage ? styles.inlineActionButtonDisabled : null,
                      ]}
                      onPress={pickImage}
                      disabled={isPickingImage}>
                      <Text style={styles.inlineImageIcon}>🖼</Text>
                    </Pressable>

                    <Pressable
                      style={styles.inlineGifButton}
                      onPress={openGifPicker}>
                      <Text style={styles.inlineGifButtonText}>GIF</Text>
                    </Pressable>
                  </View>
                </View>

                <Pressable
                  style={[
                    styles.sendButton,
                    isSendingComment ? styles.sendButtonDisabled : null,
                  ]}
                  onPress={handleAddComment}
                  disabled={isSendingComment}>
                  <Text style={styles.sendButtonText}>
                    {isSendingComment ? '...' : 'Senden'}
                  </Text>
                </Pressable>
              </View>

              {selectedImage ? (
                <View style={styles.selectedMediaWrap}>
                  <Image
                    source={{ uri: selectedImage.uri }}
                    style={styles.selectedImage}
                    resizeMode="cover"
                  />

                  <Pressable style={styles.removeMediaButton} onPress={removeSelectedImage}>
                    <Text style={styles.removeMediaButtonText}>×</Text>
                  </Pressable>
                </View>
              ) : null}

              {selectedGif ? (
                <View style={styles.selectedMediaWrap}>
                  <Image
                    source={{ uri: selectedGif.previewUrl }}
                    style={styles.selectedGif}
                    resizeMode="cover"
                  />

                  <Pressable style={styles.removeMediaButton} onPress={removeSelectedGif}>
                    <Text style={styles.removeMediaButtonText}>×</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      <Modal
        visible={gifPickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setGifPickerVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.gifSheet}>
            <View style={styles.gifSheetHeader}>
              <Text style={styles.gifSheetTitle}>GIF auswählen</Text>

              <Pressable onPress={() => setGifPickerVisible(false)}>
                <Text style={styles.gifSheetClose}>Schließen</Text>
              </Pressable>
            </View>

            <TextInput
              style={styles.gifSearchInput}
              placeholder="GIFs suchen..."
              value={gifQuery}
              onChangeText={handleGifQueryChange}
              placeholderTextColor="#8a8a8a"
              autoCapitalize="none"
              autoCorrect={false}
            />

            {isLoadingGifs ? (
              <View style={styles.gifLoadingWrap}>
                <ActivityIndicator />
              </View>
            ) : (
              <FlatList
                data={gifResults}
                keyExtractor={(item) => item.id}
                numColumns={2}
                keyboardShouldPersistTaps="handled"
                columnWrapperStyle={styles.gifGridRow}
                contentContainerStyle={styles.gifGridContent}
                renderItem={({ item }) => (
                  <Pressable style={styles.gifCard} onPress={() => chooseGif(item)}>
                    <Image
                      source={{ uri: item.previewUrl }}
                      style={styles.gifCardImage}
                      resizeMode="cover"
                    />
                  </Pressable>
                )}
                ListEmptyComponent={
                  <View style={styles.gifEmptyWrap}>
                    <Text style={styles.gifEmptyText}>Keine GIFs gefunden</Text>
                  </View>
                }
              />
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  container: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 28,
    backgroundColor: '#ffffff',
  },
  header: {
    marginTop: 24,
    marginBottom: 18,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: '#666666',
  },
  errorBox: {
    backgroundColor: '#fff1f2',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  errorText: {
    color: '#be123c',
    fontSize: 14,
    lineHeight: 20,
  },
  emptyState: {
    paddingVertical: 18,
    paddingHorizontal: 2,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 15,
    lineHeight: 22,
    color: '#666666',
  },
  commentsSection: {
    marginTop: 2,
  },
  commentBlock: {
    position: 'relative',
    paddingVertical: 12,
    borderRadius: 18,
  },
  replyOuter: {
    borderRadius: 16,
  },
  highlightBlock: {
    backgroundColor: '#f1f3f5',
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  replyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 12,
    marginLeft: 42,
  },
  repliesWrap: {
    marginTop: 2,
  },
  profileTapArea: {
    alignSelf: 'flex-start',
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 2,
  },
  avatarImage: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 10,
    marginTop: 2,
    backgroundColor: '#e5e7eb',
  },
  replyAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 2,
  },
  replyAvatarImage: {
    width: 26,
    height: 26,
    borderRadius: 13,
    marginRight: 10,
    marginTop: 2,
    backgroundColor: '#e5e7eb',
  },
  avatarOwn: {
    backgroundColor: '#2563eb',
  },
  avatarText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  replyAvatarText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 11,
  },
  commentMain: {
    flex: 1,
    paddingRight: 12,
  },
  replyMain: {
    flex: 1,
    paddingRight: 12,
  },
  commentTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  username: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
  },
  replyUsername: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111111',
  },
  usernameOwn: {
    color: '#2563eb',
  },
  metaDot: {
    marginHorizontal: 5,
    color: '#9a9a9a',
    fontSize: 12,
  },
  timeText: {
    fontSize: 13,
    color: '#8a8a8a',
    fontWeight: '500',
  },
  commentBody: {
    fontSize: 15,
    lineHeight: 21,
    color: '#111111',
  },
  replyBody: {
    fontSize: 14,
    lineHeight: 20,
    color: '#111111',
  },
  commentImage: {
    width: 170,
    height: 210,
    borderRadius: 14,
    marginTop: 10,
    backgroundColor: '#f1f1f1',
  },
  replyImage: {
    width: 140,
    height: 170,
    borderRadius: 12,
    marginTop: 8,
    backgroundColor: '#f1f1f1',
  },
  commentGif: {
    width: 170,
    height: 170,
    borderRadius: 14,
    marginTop: 10,
    backgroundColor: '#f1f1f1',
  },
  replyGif: {
    width: 140,
    height: 140,
    borderRadius: 12,
    marginTop: 8,
    backgroundColor: '#f1f1f1',
  },
  commentMeta: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaText: {
    fontSize: 13,
    color: '#8a8a8a',
    fontWeight: '500',
  },
  commentActions: {
    width: 28,
    alignItems: 'center',
    paddingTop: 2,
  },
  likeButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  likeIcon: {
    fontSize: 18,
    color: '#888888',
  },
  likeIconActive: {
    color: '#ef4444',
  },
  likeCount: {
    marginTop: 2,
    fontSize: 11,
    color: '#9a9a9a',
    fontWeight: '600',
  },
  likeCountActive: {
    color: '#ef4444',
  },
  divider: {
    marginTop: 14,
    marginLeft: 42,
    height: 1,
    backgroundColor: '#f1f1f1',
  },
  composerShell: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#efefef',
    paddingTop: 10,
    paddingBottom: 12,
    paddingHorizontal: 12,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  replyBannerText: {
    fontSize: 13,
    color: '#444444',
    fontWeight: '600',
  },
  replyBannerCancel: {
    fontSize: 13,
    color: '#2563eb',
    fontWeight: '700',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  inputWrap: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    backgroundColor: '#f5f5f5',
    borderRadius: 18,
    paddingLeft: 14,
    paddingRight: 10,
    paddingTop: 4,
    paddingBottom: 4,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  composerInput: {
    flex: 1,
    maxHeight: 112,
    paddingTop: 8,
    paddingBottom: 8,
    paddingRight: 8,
    fontSize: 15,
    color: '#111111',
  },
  inputActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 4,
  },
  inlineActionButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineActionButtonDisabled: {
    opacity: 0.6,
  },
  inlineImageIcon: {
    fontSize: 18,
  },
  inlineGifButton: {
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ececec',
  },
  inlineGifButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#111111',
  },
  selectedMediaWrap: {
    marginTop: 10,
    alignSelf: 'flex-start',
    position: 'relative',
  },
  selectedImage: {
    width: 140,
    height: 170,
    borderRadius: 14,
    backgroundColor: '#f1f1f1',
  },
  selectedGif: {
    width: 140,
    height: 140,
    borderRadius: 14,
    backgroundColor: '#f1f1f1',
  },
  removeMediaButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(17,17,17,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeMediaButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 18,
  },
  sendButton: {
    backgroundColor: '#111111',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 14,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 78,
  },
  sendButtonDisabled: {
    opacity: 0.7,
  },
  sendButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  gifSheet: {
    height: '72%',
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 18,
  },
  gifSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  gifSheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
  },
  gifSheetClose: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2563eb',
  },
  gifSearchInput: {
    height: 46,
    borderRadius: 14,
    backgroundColor: '#f5f5f5',
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#111111',
    marginBottom: 12,
  },
  gifLoadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gifGridContent: {
    paddingBottom: 20,
  },
  gifGridRow: {
    gap: 10,
    marginBottom: 10,
  },
  gifCard: {
    flex: 1,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#f1f1f1',
  },
  gifCardImage: {
    width: '100%',
    aspectRatio: 1,
  },
  gifEmptyWrap: {
    paddingTop: 30,
    alignItems: 'center',
  },
  gifEmptyText: {
    fontSize: 14,
    color: '#777777',
  },
});