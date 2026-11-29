# Found IT!

An Expo lost-and-found app for users with a verified `@cvsu.edu.ph` email address. Supabase provides authentication, PostgreSQL and private image storage.

## Setup

1. Follow [the Supabase setup guide](supabase/README.md), including the schema, signup hook, email confirmation, SMTP and email-code templates. A publishable key alone cannot set up the database.
2. Copy `.env.example` to `.env` if needed, and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY`. Use only the publishable or legacy anon key, never a secret or service-role key. Expo public variables are included in the app.
3. Run `npm install`, then `npx expo start` and launch on a device, emulator or web.

Sign up with a CVSU address, then enter the emailed verification code. If an unverified user tries to sign in, the login screen offers a link to verify and resend their code; **Forgot password?** uses a separate emailed recovery code. Post details and images are visible only to verified CVSU users; users can delete their own posts and change their own profile.

The old MongoDB and Express implementation has been removed. No old accounts, images or posts are imported. The retained `backend/.env` is not used by the app and may contain sensitive old configuration; it is currently tracked by Git and should be removed from version control and any exposed secrets rotated. The root `.env` is ignored by Git.
