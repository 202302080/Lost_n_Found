# EAS cloud builds

`eas.json` defines cloud build profiles: `development` is an internal development client, `preview` produces an installable Android APK, and `production` creates store builds. The SDK-compatible `expo-dev-client` is installed.

Before the first cloud build, link or create the intended Expo project with `eas init`, select permanent Android package and iOS bundle identifiers when prompted, and configure the Supabase public URL and publishable key as EAS environment variables in the environment used by each profile. Never put a Supabase service-role key in the app. Use `eas build --platform android --profile preview` for a presentation APK; `eas build --platform android --profile development` is for development-client testing. These commands build on Expo servers.

Push notifications additionally require platform push credentials, the Supabase function and webhook, device permission, and testing; see `supabase/README.md`. Expo linking and credentials are account-specific and cannot be verified from the repository alone.
