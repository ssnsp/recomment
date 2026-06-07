import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../supabase';

type ProfileRow = {
  id: string;
  username: string | null;
  avatar_path?: string | null;
  show_recomments_in_profile?: boolean | null;
};

export default function EditProfileScreen() {
  const router = useRouter();
  const scrollViewRef = useRef<ScrollView>(null);

  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [username, setUsername] = useState('');
  const [initialUsername, setInitialUsername] = useState('');
  const [remoteAvatarPath, setRemoteAvatarPath] = useState<string | null>(null);
  const [localAvatarUri, setLocalAvatarUri] = useState<string | null>(null);

  const [showRecommentsInProfile, setShowRecommentsInProfile] = useState(false);
  const [initialShowRecommentsInProfile, setInitialShowRecommentsInProfile] =
    useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isPickingImage, setIsPickingImage] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const avatarUrl = useMemo(() => {
    if (localAvatarUri) return localAvatarUri;
    if (!remoteAvatarPath) return '';
    const { data } = supabase.storage.from('avatars').getPublicUrl(remoteAvatarPath);
    return data.publicUrl;
  }, [localAvatarUri, remoteAvatarPath]);

  const usernameChanged = username.trim() !== initialUsername.trim();
  const avatarChanged = !!localAvatarUri;
  const privacyChanged =
    showRecommentsInProfile !== initialShowRecommentsInProfile;
  const hasChanges = usernameChanged || avatarChanged || privacyChanged;

  useEffect(() => {
    loadProfile();
  }, []);

  async function loadProfile() {
    setIsLoading(true);
    setError('');
    setSuccess('');

    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session?.user) {
      setError('Session konnte nicht geladen werden.');
      setIsLoading(false);
      return;
    }

    const { data: profileData, error: profileError } = await supabase
      .from('profiles')
      .select('id, username, avatar_path, show_recomments_in_profile')
      .eq('id', session.user.id)
      .single();

    if (profileError) {
      setError('Profil konnte nicht geladen werden.');
      setIsLoading(false);
      return;
    }

    const nextUsername = (profileData.username ?? '').trim();
    const nextPrivacy = !!profileData.show_recomments_in_profile;

    setProfile(profileData);
    setUsername(nextUsername);
    setInitialUsername(nextUsername);
    setRemoteAvatarPath(profileData.avatar_path ?? null);
    setLocalAvatarUri(null);

    setShowRecommentsInProfile(nextPrivacy);
    setInitialShowRecommentsInProfile(nextPrivacy);

    setIsLoading(false);
  }

  function validateUsername(value: string) {
    const trimmed = value.trim();

    if (!trimmed) {
      return 'Bitte einen Username eingeben.';
    }

    if (trimmed.length < 3) {
      return 'Der Username muss mindestens 3 Zeichen lang sein.';
    }

    if (trimmed.length > 20) {
      return 'Der Username darf maximal 20 Zeichen lang sein.';
    }

    if (!/^[a-zA-Z0-9_]+$/.test(trimmed)) {
      return 'Nur Buchstaben, Zahlen und Unterstriche sind erlaubt.';
    }

    return '';
  }

  function mapProfileError(message: string) {
    const upperMessage = message.toUpperCase();

    if (upperMessage.includes('USERNAME_TAKEN')) {
      return 'Dieser Username ist bereits vergeben.';
    }

    if (upperMessage.includes('DUPLICATE KEY VALUE')) {
      return 'Dieser Username ist bereits vergeben.';
    }

    if (upperMessage.includes('PROFILES_USERNAME_UNIQUE_LOWER')) {
      return 'Dieser Username ist bereits vergeben.';
    }

    if (upperMessage.includes('USERNAME_RESERVED_GUEST_PREFIX')) {
      return 'Usernames mit guest_ sind reserviert.';
    }

    return message || 'Speichern fehlgeschlagen.';
  }

  function scrollToUsernameField() {
    requestAnimationFrame(() => {
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({
          y: 220,
          animated: true,
        });
      }, 120);
    });
  }

  async function handlePickImage() {
    setError('');
    setSuccess('');
    setIsPickingImage(true);

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        setError('Bitte erlaube den Zugriff auf deine Fotos.');
        setIsPickingImage(false);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });

      if (result.canceled || !result.assets?.length) {
        setIsPickingImage(false);
        return;
      }

      setLocalAvatarUri(result.assets[0].uri);
      setIsPickingImage(false);
    } catch {
      setError('Das Bild konnte nicht ausgewählt werden.');
      setIsPickingImage(false);
    }
  }

  async function uploadAvatar(userId: string) {
    if (!localAvatarUri) {
      return remoteAvatarPath;
    }

    const response = await fetch(localAvatarUri);
    const arrayBuffer = await response.arrayBuffer();

    const fileExtMatch = localAvatarUri.match(/\.(jpg|jpeg|png|webp)$/i);
    const fileExt = fileExtMatch?.[1]?.toLowerCase() ?? 'jpg';
    const contentType =
      fileExt === 'png'
        ? 'image/png'
        : fileExt === 'webp'
          ? 'image/webp'
          : 'image/jpeg';

    const filePath = `${userId}/avatar-${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, arrayBuffer, {
        contentType,
        upsert: true,
      });

    if (uploadError) {
      throw new Error(uploadError.message);
    }

    return filePath;
  }

  async function handleSave() {
    setError('');
    setSuccess('');

    if (!profile?.id) {
      setError('Profil konnte nicht geladen werden.');
      return;
    }

    const trimmedUsername = username.trim();
    const usernameValidationError = validateUsername(trimmedUsername);

    if (usernameValidationError) {
      setError(usernameValidationError);
      return;
    }

    if (!hasChanges) {
      router.back();
      return;
    }

    setIsSaving(true);

    try {
      const nextAvatarPath = await uploadAvatar(profile.id);

      const updates: {
        username?: string;
        avatar_path?: string | null;
        show_recomments_in_profile?: boolean;
      } = {};

      if (usernameChanged) {
        updates.username = trimmedUsername;
      }

      if (avatarChanged) {
        updates.avatar_path = nextAvatarPath ?? null;
      }

      if (privacyChanged) {
        updates.show_recomments_in_profile = showRecommentsInProfile;
      }

      const { error: updateError } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', profile.id);

      if (updateError) {
        setError(mapProfileError(updateError.message));
        setIsSaving(false);
        return;
      }

      setInitialUsername(trimmedUsername);
      setRemoteAvatarPath(nextAvatarPath ?? remoteAvatarPath);
      setLocalAvatarUri(null);
      setInitialShowRecommentsInProfile(showRecommentsInProfile);
      setSuccess('Profil gespeichert.');
      setIsSaving(false);

      setTimeout(() => {
        router.back();
      }, 250);
    } catch (err: any) {
      const message = typeof err?.message === 'string' ? err.message : '';
      setError(mapProfileError(message));
      setIsSaving(false);
    }
  }

  async function readFunctionErrorContext(context: any) {
    if (!context) return null;

    try {
      if (typeof context.json === 'function') {
        return await context.json();
      }

      if (typeof context.text === 'function') {
        return await context.text();
      }

      if (typeof context === 'string') {
        return context;
      }

      return context;
    } catch {
      return null;
    }
  }

  async function handleDeleteAccountConfirmed() {
    if (isDeletingAccount) return;

    setError('');
    setSuccess('');
    setIsDeletingAccount(true);

    try {
      const { data, error: invokeError } = await supabase.functions.invoke(
        'delete-account',
        {
          body: {},
        }
      );

      if (invokeError) {
        const contextPayload = await readFunctionErrorContext(
          (invokeError as any)?.context
        );

        console.log('DELETE_ACCOUNT_INVOKE_ERROR', invokeError);
        console.log('DELETE_ACCOUNT_INVOKE_CONTEXT', contextPayload);

        const possibleMessage =
          typeof contextPayload?.error === 'string'
            ? contextPayload.error
            : typeof contextPayload?.message === 'string'
              ? contextPayload.message
              : typeof invokeError.message === 'string'
                ? invokeError.message
                : 'Account konnte nicht gelöscht werden.';

        setError(
          contextPayload
            ? `${possibleMessage}\n\n${JSON.stringify(contextPayload, null, 2)}`
            : possibleMessage
        );
        setIsDeletingAccount(false);
        return;
      }

      if (data?.error) {
        console.log('DELETE_ACCOUNT_DATA_ERROR', data);

        setError(
          typeof data.error === 'string'
            ? data.error
            : JSON.stringify(data, null, 2)
        );
        setIsDeletingAccount(false);
        return;
      }

      await supabase.auth.signOut({ scope: 'local' });
      setIsDeletingAccount(false);
      router.replace('/auth');
    } catch (err: any) {
      console.log('DELETE_ACCOUNT_CATCH_ERROR', err);

      setError(
        typeof err?.message === 'string'
          ? err.message
          : 'Account konnte nicht gelöscht werden.'
      );
      setIsDeletingAccount(false);
    }
  }

  function handleDeleteAccount() {
    if (isDeletingAccount || isSaving) return;

    Alert.alert(
      'Account löschen',
      'Willst du deinen Account wirklich endgültig löschen?',
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Löschen',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Wirklich endgültig löschen?',
              'Dein Account, deine Kommentare, Likes und zugehörigen Daten werden dauerhaft gelöscht.',
              [
                { text: 'Abbrechen', style: 'cancel' },
                {
                  text: 'Endgültig löschen',
                  style: 'destructive',
                  onPress: () => {
                    void handleDeleteAccountConfirmed();
                  },
                },
              ]
            );
          },
        },
      ]
    );
  }

  function handleRemoveSelectedImage() {
    if (!localAvatarUri) return;
    setLocalAvatarUri(null);
  }

  function handleBack() {
    if (isSaving || isDeletingAccount) return;

    if (hasChanges) {
      Alert.alert(
        'Änderungen verwerfen?',
        'Deine Änderungen wurden noch nicht gespeichert.',
        [
          { text: 'Weiter bearbeiten', style: 'cancel' },
          {
            text: 'Verwerfen',
            style: 'destructive',
            onPress: () => router.back(),
          },
        ]
      );
      return;
    }

    router.back();
  }

  const avatarInitial = (username.trim()[0] || 'R').toUpperCase();

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>Profil wird geladen ...</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.keyboard}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Pressable onPress={handleBack} hitSlop={10}>
            <Text style={styles.topBarAction}>Zurück</Text>
          </Pressable>

          <Text style={styles.topBarTitle}>Profil bearbeiten</Text>

          <Pressable onPress={handleSave} disabled={isSaving || isDeletingAccount} hitSlop={10}>
            <Text
              style={[
                styles.topBarSave,
                !hasChanges || isSaving || isDeletingAccount
                  ? styles.topBarSaveDisabled
                  : null,
              ]}>
              Speichern
            </Text>
          </Pressable>
        </View>

        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}>
          <View style={styles.heroCard}>
            <View style={styles.avatarWrap}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Text style={styles.avatarPlaceholderText}>{avatarInitial}</Text>
                </View>
              )}

              {isPickingImage ? (
                <View style={styles.avatarLoadingBadge}>
                  <ActivityIndicator size="small" color="#111111" />
                </View>
              ) : null}
            </View>

            <Pressable style={styles.changePhotoButton} onPress={handlePickImage}>
              <Text style={styles.changePhotoText}>Foto ändern</Text>
            </Pressable>

            {localAvatarUri ? (
              <Pressable
                style={styles.removePhotoButton}
                onPress={handleRemoveSelectedImage}>
                <Text style={styles.removePhotoText}>Ausgewähltes Foto entfernen</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.formCard}>
            <Text style={styles.sectionLabel}>Username</Text>

            <TextInput
              style={styles.input}
              value={username}
              onChangeText={(text) => {
                setUsername(text);
                if (error) setError('');
                if (success) setSuccess('');
              }}
              onFocus={scrollToUsernameField}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="username"
              placeholderTextColor="#9ca3af"
              maxLength={20}
              returnKeyType="done"
              editable={!isSaving && !isDeletingAccount}
            />

            <Text style={styles.helperText}>
              3–20 Zeichen. Nur Buchstaben, Zahlen und Unterstriche.
            </Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.sectionLabel}>Privatsphäre</Text>

            <View style={styles.settingRow}>
              <View style={styles.settingTextWrap}>
                <Text style={styles.settingTitle}>ReComments im Profil anzeigen</Text>
                <Text style={styles.settingDescription}>
                  Andere Nutzer können deine ReComments in deinem Profil sehen.
                </Text>
              </View>

              <Switch
                value={showRecommentsInProfile}
                onValueChange={(value) => {
                  setShowRecommentsInProfile(value);
                  if (error) setError('');
                  if (success) setSuccess('');
                }}
                disabled={isSaving || isDeletingAccount}
              />
            </View>
          </View>

          <View style={styles.deleteCard}>
            <Text style={styles.deleteCardTitle}>Gefahrenbereich</Text>
            <Text style={styles.deleteCardText}>
              Wenn du deinen Account löschst, werden dein Profil, deine Kommentare,
              Likes und zugehörigen Daten dauerhaft entfernt.
            </Text>

            <Pressable
              style={[
                styles.deleteButton,
                isDeletingAccount ? styles.deleteButtonDisabled : null,
              ]}
              onPress={handleDeleteAccount}
              disabled={isDeletingAccount || isSaving}>
              {isDeletingAccount ? (
                <ActivityIndicator color="#dc2626" />
              ) : (
                <Text style={styles.deleteButtonText}>Account löschen</Text>
              )}
            </Pressable>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          {success ? <Text style={styles.successText}>{success}</Text> : null}
        </ScrollView>

        <View style={styles.bottomBar}>
          <Pressable
            style={[
              styles.saveButton,
              !hasChanges || isSaving || isDeletingAccount
                ? styles.saveButtonDisabled
                : null,
            ]}
            onPress={handleSave}
            disabled={!hasChanges || isSaving || isDeletingAccount}>
            {isSaving ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.saveButtonText}>Änderungen speichern</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboard: {
    flex: 1,
    backgroundColor: '#f6f7f9',
  },
  container: {
    flex: 1,
    backgroundColor: '#f6f7f9',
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
  topBar: {
    paddingTop: Platform.OS === 'ios' ? 62 : 22,
    paddingHorizontal: 18,
    paddingBottom: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eceef2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBarAction: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111111',
    minWidth: 70,
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111111',
  },
  topBarSave: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
    minWidth: 70,
    textAlign: 'right',
  },
  topBarSaveDisabled: {
    color: '#9ca3af',
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 140,
    gap: 16,
  },
  heroCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  avatarWrap: {
    position: 'relative',
    marginBottom: 14,
  },
  avatar: {
    width: 118,
    height: 118,
    borderRadius: 59,
    backgroundColor: '#e5e7eb',
  },
  avatarPlaceholder: {
    width: 118,
    height: 118,
    borderRadius: 59,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPlaceholderText: {
    color: '#ffffff',
    fontSize: 40,
    fontWeight: '700',
  },
  avatarLoadingBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  changePhotoButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#111111',
  },
  changePhotoText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  removePhotoButton: {
    marginTop: 12,
  },
  removePhotoText: {
    fontSize: 14,
    color: '#6b7280',
    fontWeight: '600',
  },
  formCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 18,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6b7280',
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    color: '#111111',
  },
  helperText: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 19,
    color: '#6b7280',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  settingTextWrap: {
    flex: 1,
    paddingRight: 8,
  },
  settingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 4,
  },
  settingDescription: {
    fontSize: 13,
    lineHeight: 19,
    color: '#6b7280',
  },
  deleteCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  deleteCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#b91c1c',
    marginBottom: 8,
  },
  deleteCardText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#7f1d1d',
    marginBottom: 14,
  },
  deleteButton: {
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fff1f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButtonDisabled: {
    opacity: 0.65,
  },
  deleteButtonText: {
    color: '#dc2626',
    fontSize: 15,
    fontWeight: '700',
  },
  errorText: {
    marginTop: -4,
    color: '#d11a2a',
    fontSize: 14,
    lineHeight: 20,
  },
  successText: {
    marginTop: -4,
    color: '#15803d',
    fontSize: 14,
    lineHeight: 20,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 28 : 16,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#eceef2',
  },
  saveButton: {
    backgroundColor: '#111111',
    borderRadius: 18,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.45,
  },
  saveButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});