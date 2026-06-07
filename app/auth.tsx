import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../supabase';

type CurrentUserProfileRow = {
  id: string;
  username: string | null;
  is_guest?: boolean | null;
};

export default function AuthScreen() {
  const router = useRouter();

  const params = useLocalSearchParams<{
    hideGuestOption?: string;
    mode?: string;
  }>();

  const [isLogin, setIsLogin] = useState(params.mode === 'signup' ? false : true);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGuestLoading, setIsGuestLoading] = useState(false);

  const shouldHideGuestOption = useMemo(() => {
    return params.hideGuestOption === '1';
  }, [params.hideGuestOption]);

  function mapAuthError(message: string) {
    const upperMessage = message.toUpperCase();

    if (upperMessage.includes('USERNAME_TAKEN')) {
      return 'Dieser Username ist bereits vergeben.';
    }

    if (upperMessage.includes('USERNAME_REQUIRED')) {
      return 'Bitte einen Username eingeben.';
    }

    if (upperMessage.includes('USERNAME_RESERVED_GUEST_PREFIX')) {
      return 'Usernames mit guest_ sind reserviert.';
    }

    if (
      upperMessage.includes('USER ALREADY REGISTERED') ||
      upperMessage.includes('ALREADY BEEN REGISTERED') ||
      upperMessage.includes('IDENTITY_ALREADY_EXISTS')
    ) {
      return 'Diese E-Mail ist bereits registriert.';
    }

    if (upperMessage.includes('INVALID LOGIN CREDENTIALS')) {
      return 'Login fehlgeschlagen. Prüfe E-Mail und Passwort.';
    }

    if (upperMessage.includes('PASSWORD SHOULD BE AT LEAST 6 CHARACTERS')) {
      return 'Das Passwort muss mindestens 6 Zeichen lang sein.';
    }

    if (upperMessage.includes('ANONYMOUS SIGN-INS ARE DISABLED')) {
      return 'Gastzugang ist aktuell nicht verfügbar.';
    }

    if (upperMessage.includes('DUPLICATE KEY VALUE')) {
      return 'Dieser Username ist bereits vergeben.';
    }

    if (upperMessage.includes('PROFILES_USERNAME_UNIQUE_LOWER')) {
      return 'Dieser Username ist bereits vergeben.';
    }

    return message || 'Es ist ein unerwarteter Fehler aufgetreten.';
  }

  function generateGuestUsername() {
    const randomNumber = Math.floor(10000 + Math.random() * 90000);
    return `guest_${randomNumber}`;
  }

  async function saveGuestProfile(userId: string) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const guestUsername = generateGuestUsername();

      const { error: profileError } = await supabase.from('profiles').upsert(
        {
          id: userId,
          username: guestUsername,
          is_guest: true,
        },
        {
          onConflict: 'id',
        }
      );

      if (!profileError) {
        const { error: userUpdateError } = await supabase.auth.updateUser({
          data: {
            username: guestUsername,
            is_guest: true,
          },
        });

        if (userUpdateError) {
          return {
            success: true,
            username: guestUsername,
          };
        }

        return {
          success: true,
          username: guestUsername,
        };
      }

      const upperMessage = profileError.message.toUpperCase();

      const isDuplicateUsername =
        upperMessage.includes('DUPLICATE KEY VALUE') ||
        upperMessage.includes('PROFILES_USERNAME_UNIQUE_LOWER') ||
        upperMessage.includes('USERNAME_TAKEN');

      if (isDuplicateUsername) {
        continue;
      }

      throw new Error(profileError.message);
    }

    throw new Error('Gast-Username konnte nicht erstellt werden. Bitte versuche es erneut.');
  }

  async function handleGuestLogin() {
    setError('');
    setSuccess('');
    setIsGuestLoading(true);

    try {
      const { data, error: anonymousError } = await supabase.auth.signInAnonymously();

      if (anonymousError) {
        setError(mapAuthError(anonymousError.message));
        setIsGuestLoading(false);
        return;
      }

      const createdUser = data.user;

      if (!createdUser) {
        setError('Gastzugang konnte nicht erstellt werden.');
        setIsGuestLoading(false);
        return;
      }

      const guestProfileResult = await saveGuestProfile(createdUser.id);

      if (!guestProfileResult.success) {
        setError('Gastprofil konnte nicht erstellt werden.');
        setIsGuestLoading(false);
        return;
      }

      setSuccess(`Du bist jetzt als ${guestProfileResult.username} unterwegs.`);
      setIsGuestLoading(false);

      setTimeout(() => {
        router.replace('/');
      }, 150);
    } catch (err: any) {
      const message = typeof err?.message === 'string' ? err.message : '';
      setError(mapAuthError(message));
      setIsGuestLoading(false);
    }
  }

  async function getCurrentUserContext() {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return {
        user: null,
        isGuest: false,
      };
    }

    let isGuest = user.is_anonymous === true;

    if (!isGuest) {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('id, username, is_guest')
        .eq('id', user.id)
        .maybeSingle();

      const profile = (profileData as CurrentUserProfileRow | null) ?? null;
      isGuest = !!profile?.is_guest;
    }

    return {
      user,
      isGuest,
    };
  }

  async function upgradeGuestToRealAccount(
    userId: string,
    trimmedUsername: string,
    trimmedEmail: string,
    trimmedPassword: string
  ) {
    const { error: profileUsernameError } = await supabase
      .from('profiles')
      .update({
        username: trimmedUsername,
      })
      .eq('id', userId);

    if (profileUsernameError) {
      throw new Error(profileUsernameError.message);
    }

    const { error: authUpgradeError } = await supabase.auth.updateUser({
      email: trimmedEmail,
      password: trimmedPassword,
      data: {
        username: trimmedUsername,
        is_guest: false,
      },
    });

    if (authUpgradeError) {
      throw new Error(authUpgradeError.message);
    }

    const { error: profileFinalizeError } = await supabase
      .from('profiles')
      .update({
        username: trimmedUsername,
        is_guest: false,
      })
      .eq('id', userId);

    if (profileFinalizeError) {
      throw new Error(profileFinalizeError.message);
    }
  }

  async function handleAuth() {
    setError('');
    setSuccess('');

    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();

    if (!trimmedEmail || !trimmedPassword) {
      setError('Bitte E-Mail und Passwort ausfüllen.');
      return;
    }

    if (!isLogin && !trimmedUsername) {
      setError('Bitte einen Username eingeben.');
      return;
    }

    if (!isLogin && trimmedUsername.toLowerCase().startsWith('guest_')) {
      setError('Usernames mit guest_ sind reserviert.');
      return;
    }

    if (trimmedPassword.length < 6) {
      setError('Das Passwort muss mindestens 6 Zeichen lang sein.');
      return;
    }

    setIsLoading(true);

    try {
      if (isLogin) {
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password: trimmedPassword,
        });

        if (loginError) {
          setError(mapAuthError(loginError.message));
          setIsLoading(false);
          return;
        }

        setSuccess('Login erfolgreich.');
        setIsLoading(false);

        setTimeout(() => {
          router.replace('/');
        }, 100);

        return;
      }

      const { user: currentUser, isGuest } = await getCurrentUserContext();

      if (currentUser && isGuest) {
        await upgradeGuestToRealAccount(
          currentUser.id,
          trimmedUsername,
          trimmedEmail,
          trimmedPassword
        );

        setSuccess('Registrierung erfolgreich. Du bist jetzt eingeloggt.');
        setUsername('');
        setEmail('');
        setPassword('');
        setIsLoading(false);

        setTimeout(() => {
          router.replace('/');
        }, 100);

        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password: trimmedPassword,
        options: {
          data: {
            username: trimmedUsername,
            is_guest: false,
          },
        },
      });

      if (signUpError) {
        setError(mapAuthError(signUpError.message));
        setIsLoading(false);
        return;
      }

      const createdUser = data.user;
      const createdSession = data.session;

      if (!createdUser) {
        setError('Registrierung fehlgeschlagen.');
        setIsLoading(false);
        return;
      }

      if (createdSession) {
        setSuccess('Registrierung erfolgreich. Du bist jetzt eingeloggt.');

        setUsername('');
        setEmail('');
        setPassword('');
        setIsLoading(false);

        setTimeout(() => {
          router.replace('/');
        }, 100);

        return;
      }

      setSuccess(
        'Registrierung erfolgreich. Prüfe jetzt deine E-Mails und bestätige deinen Account.'
      );

      setUsername('');
      setEmail('');
      setPassword('');
      setIsLoading(false);
    } catch (err: any) {
      const message = typeof err?.message === 'string' ? err.message : '';
      setError(mapAuthError(message));
      setIsLoading(false);
    }
  }

  const isAnyLoading = isLoading || isGuestLoading;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{isLogin ? 'Login' : 'Registrieren'}</Text>
      <Text style={styles.subtitle}>
        {isLogin
          ? shouldHideGuestOption
            ? 'Melde dich an oder erstelle jetzt deinen Account.'
            : 'Melde dich an oder fahre direkt als Gast fort.'
          : 'Erstelle deinen Account für ReComment.'}
      </Text>

      {!isLogin ? (
        <TextInput
          style={styles.input}
          placeholder="Username"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor="#888"
          editable={!isAnyLoading}
        />
      ) : null}

      <TextInput
        style={styles.input}
        placeholder="E-Mail"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        placeholderTextColor="#888"
        editable={!isAnyLoading}
      />

      <TextInput
        style={styles.input}
        placeholder="Passwort"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor="#888"
        editable={!isAnyLoading}
      />

      <Pressable
        style={[styles.button, isAnyLoading ? styles.buttonDisabled : null]}
        onPress={handleAuth}
        disabled={isAnyLoading}>
        {isLoading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>
            {isLogin ? 'Login' : 'Registrieren'}
          </Text>
        )}
      </Pressable>

      {isLogin && !shouldHideGuestOption ? (
        <Pressable
          style={[
            styles.guestButton,
            isAnyLoading ? styles.buttonDisabled : null,
          ]}
          onPress={handleGuestLogin}
          disabled={isAnyLoading}>
          {isGuestLoading ? (
            <ActivityIndicator color="#111111" />
          ) : (
            <Text style={styles.guestButtonText}>Continue as Guest</Text>
          )}
        </Pressable>
      ) : null}

      <Pressable
        onPress={() => {
          if (isAnyLoading) return;
          setIsLogin(!isLogin);
          setError('');
          setSuccess('');
        }}>
        <Text style={styles.switchText}>
          {isLogin
            ? 'Noch kein Account? Registrieren'
            : 'Schon einen Account? Login'}
        </Text>
      </Pressable>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {success ? <Text style={styles.successText}>{success}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    marginBottom: 8,
    color: '#111111',
  },
  subtitle: {
    fontSize: 15,
    color: '#555555',
    marginBottom: 24,
    lineHeight: 22,
  },
  input: {
    borderWidth: 1,
    borderColor: '#dddddd',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 12,
    backgroundColor: '#ffffff',
    color: '#111111',
  },
  button: {
    backgroundColor: '#111111',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  guestButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#111111',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  guestButtonText: {
    color: '#111111',
    fontSize: 15,
    fontWeight: '600',
  },
  switchText: {
    marginTop: 16,
    color: '#2563eb',
    fontSize: 15,
  },
  errorText: {
    marginTop: 14,
    color: '#d11a2a',
    fontSize: 14,
    lineHeight: 20,
  },
  successText: {
    marginTop: 14,
    color: '#15803d',
    fontSize: 14,
    lineHeight: 20,
  },
});