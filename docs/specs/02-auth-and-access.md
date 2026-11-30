# 02 Auth and access

## Sign-in

- Supabase Auth with an email magic link. There are no passwords and no social logins.
- Sign-in screen: an email field and a "Send sign-in link" button. The confirmation state reads "Check your email. Open the link on this device."
- Redirect targets:
  - Web: the site URL plus `/auth/callback`.
  - Native: an app deep link (`soulwrite://auth/callback`). The scheme is set in `app.json`. Add both URLs to Supabase Auth's redirect allow list.
- Store the session on native with secure storage, and on web with local storage (the supabase-js default). Check the current Expo SecureStore size limits before you store the session there. If the session is too large, use the AsyncStorage pattern from the Supabase Expo guide.
- Signed-out users see only the sign-in screen. All other routes redirect to it.

Verify before you build: the current Supabase + Expo magic-link deep-link guide. Don't build this from memory.

## First sign-in

On the first session, the client runs `ensure_user_setup()`, a SQL function. It creates the user's default voice profile with the default rules (see 01-data-model.md) if none exists.

## The ai_access switch

- AI features work only for users with a row in `ai_access`.
- To give someone access, insert their user id in the Supabase dashboard:
  `insert into ai_access (user_id, note) values ('<uuid>', 'friend testing');`
- To remove access, delete the row.
- Every Edge Function checks the row first. If it's missing, the function returns 403 `{error:'no_ai_access'}`.
- In the UI, users without access see the chat input disabled, with this label: "AI is off for this account. You can still write and edit." Every non-AI feature (projects, editing, bible, voice) still works.
- Daily limit: `ai_access.daily_call_limit`, default 200 calls. Over the limit, the function returns 429 `{error:'daily_limit'}`, and the UI shows "Daily AI limit reached. Resets at midnight UTC."

## Data deletion

Account settings has a "Delete account" button. It needs a typed confirmation. An Edge Function using the service role deletes the auth user, and all rows cascade. The confirmation text names what is lost: every project, chapter, bible card and chat.
