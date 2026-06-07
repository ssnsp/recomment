import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req) => {
  try {
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        { status: 401 }
      );
    }

    const token = authHeader.replace('Bearer ', '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ error: 'Missing bearer token' }),
        { status: 401 }
      );
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const {
      data: { user },
      error: userError,
    } = await admin.auth.getUser(token);

    if (userError || !user) {
      return new Response(
        JSON.stringify({
          error: userError?.message || 'Unauthorized',
        }),
        { status: 401 }
      );
    }

    const userId = user.id;

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('avatar_path')
      .eq('id', userId)
      .maybeSingle();

    if (profileError) {
      return new Response(
        JSON.stringify({ error: profileError.message }),
        { status: 500 }
      );
    }

    if (profile?.avatar_path) {
      const { error: avatarRemoveError } = await admin.storage
        .from('avatars')
        .remove([profile.avatar_path]);

      if (avatarRemoveError) {
        return new Response(
          JSON.stringify({ error: avatarRemoveError.message }),
          { status: 500 }
        );
      }
    }

    const { data: comments, error: commentsReadError } = await admin
      .from('comments')
      .select('image_path')
      .eq('user_id', userId);

    if (commentsReadError) {
      return new Response(
        JSON.stringify({ error: commentsReadError.message }),
        { status: 500 }
      );
    }

    if (comments?.length) {
      const imagePaths = comments
        .map((item) => item.image_path)
        .filter((value): value is string => !!value);

      if (imagePaths.length > 0) {
        const { error: commentImagesRemoveError } = await admin.storage
          .from('comment-images')
          .remove(imagePaths);

        if (commentImagesRemoveError) {
          return new Response(
            JSON.stringify({ error: commentImagesRemoveError.message }),
            { status: 500 }
          );
        }
      }
    }

    const { error: likesDeleteError } = await admin
      .from('comment_likes')
      .delete()
      .eq('user_id', userId);

    if (likesDeleteError) {
      return new Response(
        JSON.stringify({ error: likesDeleteError.message }),
        { status: 500 }
      );
    }

    const { error: commentsDeleteError } = await admin
      .from('comments')
      .delete()
      .eq('user_id', userId);

    if (commentsDeleteError) {
      return new Response(
        JSON.stringify({ error: commentsDeleteError.message }),
        { status: 500 }
      );
    }

    const { error: threadsUpdateError } = await admin
      .from('threads')
      .update({ user_id: null })
      .eq('user_id', userId);

    if (threadsUpdateError) {
      return new Response(
        JSON.stringify({ error: threadsUpdateError.message }),
        { status: 500 }
      );
    }

    const { error: profileDeleteError } = await admin
      .from('profiles')
      .delete()
      .eq('id', userId);

    if (profileDeleteError) {
      return new Response(
        JSON.stringify({ error: profileDeleteError.message }),
        { status: 500 }
      );
    }

    const { error: deleteUserError } = await admin.auth.admin.deleteUser(userId);

    if (deleteUserError) {
      return new Response(
        JSON.stringify({ error: deleteUserError.message }),
        { status: 500 }
      );
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
    });
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500 }
    );
  }
});