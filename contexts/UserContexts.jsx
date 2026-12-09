import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { imageUrl } from "../lib/data";
import { normalizeCvsuEmail } from "../lib/signup-validation";
import { unregisterPushDevice } from "../lib/pushNotifications";
import { setListCacheOwner } from "../lib/listCache";
import { Image } from "expo-image";
import { Platform } from "react-native";

export const UserContext = createContext();
export function UserProvider({ children }) {
	useEffect(() => { if (Platform.OS === 'ios') Image.configureCache({ maxMemoryCost: 32 * 1024 * 1024, maxMemoryCount: 30 }) }, []);
	const [user, setUser] = useState(null);
	const [loading, setLoading] = useState(true);
	const [sessionError, setSessionError] = useState(false);
	const [mfaRequired, setMfaRequired] = useState(false);
	const [postsVersion, setPostsVersion] = useState(0);
	useEffect(() => { setListCacheOwner(user?.id || null); return () => { setListCacheOwner(null); Image.clearMemoryCache().catch(() => {}) } }, [user?.id]);
	const mounted = useRef(false);
	const revision = useRef(0);
	const loadUser = useCallback(async (session) => {
		const current = ++revision.current;
		if (!session?.user) {
			if (mounted.current) {
				setUser(null);
				setMfaRequired(false);
				setSessionError(false);
				setLoading(false);
			}
			return;
		}
		try {
			const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(session.access_token)
			if (assuranceError) throw assuranceError
			if (!mounted.current || current !== revision.current) return
			if (assurance.currentLevel !== 'aal2' && assurance.nextLevel === 'aal2') {
				setUser(null); setMfaRequired(true); setSessionError(false); return
			}
			setMfaRequired(false)
			const { data, error } = await supabase.from("profiles").select("*").eq("id", session.user.id).single();
			if (error) throw error;
			const picture = data?.avatar_path ? await imageUrl("avatars", data.avatar_path) : null;
			if (!mounted.current || current !== revision.current) return;
			setUser({
				id: session.user.id,
				email: session.user.email,
				firstName: data.first_name,
				lastName: data.last_name,
				profilePic: picture,
				avatarPath: data.avatar_path,
				onboardingCompleted: data.onboarding_completed,
			});
			setSessionError(false);
		} catch (error) {
			if (mounted.current && current === revision.current) {
				console.error("Could not load account profile:", error?.code || error?.name);
				setSessionError(true);
			}
		} finally {
			if (mounted.current && current === revision.current) setLoading(false);
		}
	}, []);
	const retrySession = useCallback(async () => {
		const current = ++revision.current;
		setLoading(true);
		setSessionError(false);
		try {
			const { data, error } = await supabase.auth.getSession();
			if (error) throw error;
			if (mounted.current && current === revision.current) await loadUser(data.session);
		} catch (error) {
			if (mounted.current && current === revision.current) {
				setSessionError(true);
				setLoading(false);
			}
		}
	}, [loadUser]);
	useEffect(() => {
		mounted.current = true;
		retrySession();
		const {
			data: { subscription },
		} = supabase.auth.onAuthStateChange((event, session) => {
			if (event === "MFA_CHALLENGE_VERIFIED") {
                // Supabase's Realtime client does not update its token for this Auth event.
                setTimeout(() => { if (mounted.current && session?.access_token) supabase.realtime.setAuth(session.access_token) }, 0)
                return
            }
            if (event === "TOKEN_REFRESHED") return;
			const current = ++revision.current;
			if (mounted.current) setLoading(true);
			setTimeout(() => {
				if (mounted.current && current === revision.current) loadUser(session);
			}, 0);
		});
		return () => {
			mounted.current = false;
			revision.current++;
			subscription.unsubscribe();
		};
	}, [loadUser, retrySession]);
	async function login(email, password) {
		setLoading(true);
		try {
			const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
			if (error) throw error;
		} catch (error) {
			setLoading(false);
			throw error;
		}
	}
	async function register(email, password, firstName, lastName) {
		const normalized = normalizeCvsuEmail(email);
		const { data, error } = await supabase.auth.signUp({
			email: normalized,
			password,
			options: { data: { first_name: firstName.trim(), last_name: lastName.trim() } },
		});
		if (error) throw error;
		if (data.session) {
			await supabase.auth.signOut();
			throw new Error("Email confirmation is not enabled in Supabase. Contact the administrator.");
		}
		if (Array.isArray(data.user?.identities) && data.user.identities.length === 0) {
			const existing = new Error("This email may already have an account. Please log in or reset your password.");
			existing.code = "account_may_exist";
			throw existing;
		}
	}
	async function logout() {
		await unregisterPushDevice();
		const { error } = await supabase.auth.signOut();
		if (error) throw error;
	}
	function updateUser(changes) {
		setUser((prev) => (prev ? { ...prev, ...changes } : prev));
	}
	return (
		<UserContext.Provider
			value={{
				user,
				mfaRequired,
				loading,
				sessionError,
				retrySession,
				login,
				register,
				logout,
				updateUser,
				postsVersion,
				notifyPostsChanged: () => setPostsVersion((v) => v + 1),
			}}>
			{children}
		</UserContext.Provider>
	);
}
