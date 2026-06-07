import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';

const supabaseUrl = 'https://qppcvelzhwjwqvvbhfvv.supabase.co';
const supabaseAnonKey = 'sb_publishable_-ihD0A8BGRuMpSId5gSRUQ_lzMiellm';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});