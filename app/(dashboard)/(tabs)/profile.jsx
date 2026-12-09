import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { useWalkthrough } from "../../../components/Walkthrough";
import { Avatar } from "../../../components/AccountUI";
import { C, ui } from "../../../components/AppUI";
import TermsModal from "../../../components/TermsModal";
import { useNotifications } from "../../../contexts/NotificationsContext";
import { useAccountStatus } from "../../../contexts/AccountStatusContext";
import { useUser } from "../../../hooks/useUser";
import { useIsAdmin } from "../../../hooks/useIsAdmin";
import { errorMessage } from "../../../lib/errors";

function Section({ title, children }) {
	return (
		<View style={{ marginTop: 22 }}>
			<Text accessibilityRole="header" style={{ color: C.text, fontSize: 17, fontWeight: "700", marginBottom: 10 }}>
				{title}
			</Text>
			<View style={{ backgroundColor: C.group, borderRadius: 16, overflow: "hidden" }}>{children}</View>
		</View>
	);
}

function AccountRow({ icon, title, subtitle, onPress, last = false }) {
	return (
		<Pressable
			accessibilityRole="button"
			onPress={onPress}
			android_ripple={{ color: "#20573320" }}
			style={({ pressed }) => ({
				minHeight: 62,
				flexDirection: "row",
				alignItems: "center",
				gap: 12,
				paddingHorizontal: 15,
				paddingVertical: 10,
				borderBottomWidth: last ? 0 : 1,
				borderBottomColor: "#dfdfd9",
				backgroundColor: pressed ? "#e6e9df" : "transparent",
			})}>
			<View style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: C.card }}>
				<MaterialCommunityIcons name={icon} size={21} color={C.green} />
			</View>
			<View style={{ flex: 1, minWidth: 0 }}>
				<Text style={{ color: C.text, fontSize: 15, fontWeight: "700" }}>{title}</Text>
				{!!subtitle && <Text style={{ color: C.muted, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{subtitle}</Text>}
			</View>
			<MaterialCommunityIcons name="chevron-right" size={22} color={C.muted} />
		</Pressable>
	);
}

export default function Profile() {
	const router = useRouter();
	const walkthrough = useWalkthrough();
	const { user, logout } = useUser();
	const { isAdmin, error: adminError, refresh: refreshAdmin } = useIsAdmin();
	const { pushState, pushBusy, enablePhoneNotifications, disablePhoneNotifications } = useNotifications();
	const { level: accountLevel, endsAt, suspended, refresh: refreshAccountStatus } = useAccountStatus();
	const [dialog, setDialog] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [showTerms, setShowTerms] = useState(false);
	const [policyDocument, setPolicyDocument] = useState("terms");
	const accountStatus = accountLevel && accountLevel !== "none" ? { restriction_level: accountLevel, ends_at: endsAt } : null;
	useFocusEffect(
		useCallback(() => {
			if (user?.id) refreshAccountStatus();
		}, [user?.id, refreshAccountStatus]),
	);
	const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || "CVSU user";
	const pushLabel =
		pushState === "enabled"
			? "On"
			: pushState === "checking"
				? "Checking..."
				: pushState === "development-build-required"
					? "Requires a development build"
					: pushState === "unsupported"
						? "Available in the mobile app"
						: "Off";
	const openDialog = (value) => {
		setError("");
		setDialog(value);
	};
	async function signOut() {
		setBusy(true);
		setError("");
		try {
			await logout();
			setDialog("");
		} catch (e) {
			setError(errorMessage(e, "Could not log out. Check your connection and try again."));
		} finally {
			setBusy(false);
		}
	}
	async function togglePhone() {
		setError("");
		try {
			if (pushState === "enabled") await disablePhoneNotifications();
			else await enablePhoneNotifications();
			setDialog("");
		} catch (e) {
			const message = String(e?.message || "");
			setError(
				/development build|project ID|Notifications are off|mobile app/.test(message)
					? message
					: errorMessage(e, "Could not update phone notifications. Please try again."),
			);
		}
	}
	return (
		<View style={ui.page}>
			<ScrollView contentContainerStyle={[ui.content, { paddingTop: 8, paddingBottom: 30 }]}>
				<View style={ui.tabHeader}>
					<Text accessibilityRole="header" style={ui.title}>
						{isAdmin ? "Administrator" : "Profile"}
					</Text>
				</View>
				<View style={{ alignItems: "center", paddingTop: 24, paddingBottom: 8 }}>
					<View>
						<Avatar uri={user?.profilePic} size={96} />
						{!suspended && (
							<TouchableOpacity
								accessibilityRole="button"
								accessibilityLabel="Edit profile"
								onPress={() => router.push("/(dashboard)/edit-profile")}
								style={{
									position: "absolute",
									right: -5,
									bottom: -2,
									width: 40,
									height: 40,
									borderRadius: 20,
									backgroundColor: C.card,
									borderWidth: 1,
									borderColor: C.line,
									alignItems: "center",
									justifyContent: "center",
								}}
								hitSlop={4}>
								<MaterialCommunityIcons name="pencil-outline" size={20} color={C.green} />
							</TouchableOpacity>
						)}
					</View>
					<Text style={[ui.heading, { marginTop: 16, textAlign: "center" }]}>{name}</Text>
					{!!user?.email && <Text style={[ui.muted, { marginTop: 4, textAlign: "center" }]}>{user.email}</Text>}
					{isAdmin && (
						<View style={{ backgroundColor: C.sage, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, marginTop: 8 }}>
							<Text style={{ color: C.green, fontWeight: "700", fontSize: 11 }}>ADMINISTRATOR</Text>
						</View>
					)}
					{!suspended && (
						<TouchableOpacity
							accessibilityRole="button"
							onPress={() => router.push("/(dashboard)/edit-profile")}
							style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, marginTop: 3 }}>
							<Text style={{ color: C.green, fontWeight: "700" }}>Edit profile</Text>
						</TouchableOpacity>
					)}
				</View>
				{isAdmin && !suspended && (
					<Section title="Administration">
						<AccountRow
							icon="view-dashboard-outline"
							title="Overview"
							subtitle="Counts, trends and recent activity"
							onPress={() => router.push("/(dashboard)/admin")}
						/>
						<AccountRow
							icon="shield-check-outline"
							title="Moderation queue"
							subtitle="Review reports and handover requests"
							onPress={() => router.push("/(dashboard)/admin/moderation")}
						/>
						<AccountRow
							icon="cube-outline"
							title="Items"
							subtitle="Search and moderate item reports"
							onPress={() => router.push("/(dashboard)/admin/items")}
						/>
						<AccountRow
							icon="swap-horizontal"
							title="Requests"
							subtitle="Review requests and initial responses"
							onPress={() => router.push("/(dashboard)/admin/requests")}
						/>
						<AccountRow
							icon="clipboard-text-clock-outline"
							title="Audit log"
							subtitle="Every administrative action"
							onPress={() => router.push("/(dashboard)/admin/audit")}
						/>
						<AccountRow
							icon="bug-outline"
							title="Bug reports"
							subtitle="Review system bug reports"
							onPress={() => router.push("/(dashboard)/admin/bugs")}
						/>
					</Section>
				)}
				{!!adminError && (
					<View style={[ui.card, { padding: 15, marginTop: 16, borderColor: "#e7c4bf" }]}>
						<Text style={{ color: C.text, fontWeight: "700" }}>Could not check administrator access</Text>
						<Text style={[ui.muted, { marginTop: 4, lineHeight: 19 }]}>{adminError}</Text>
						<TouchableOpacity accessibilityRole="button" onPress={refreshAdmin} style={[ui.outline, { marginTop: 12 }]}>
							<Text style={{ color: C.green, fontWeight: "700" }}>Check again</Text>
						</TouchableOpacity>
					</View>
				)}
				{!!accountStatus && (
					<View
						style={[
							ui.card,
							{
								marginTop: 18,
								borderColor: accountStatus.restriction_level === "suspended" ? "#e7c4bf" : "#e7d9bf",
								backgroundColor: accountStatus.restriction_level === "suspended" ? "#fdf3f1" : "#fdf8ef",
							},
						]}>
						<View style={[ui.row, { gap: 8, alignItems: "flex-start" }]}>
							<MaterialCommunityIcons
								name="shield-account-outline"
								size={22}
								color={accountStatus.restriction_level === "suspended" ? "#a63429" : "#8b390d"}
							/>
							<View style={{ flex: 1 }}>
								<Text style={{ color: C.text, fontWeight: "700", fontSize: 16 }}>
									{accountStatus.restriction_level === "suspended" ? "Your account is suspended" : "Your account is limited"}
								</Text>
								<Text style={[ui.muted, { marginTop: 5, lineHeight: 20 }]}>
									{accountStatus.restriction_level === "suspended"
										? "Most app features are unavailable while this restriction is active. Only this profile is available until the restriction is lifted or expires."
										: "You can browse, but creating requests, messages, reports and handover reviews is unavailable."}
									{accountStatus.ends_at
										? ` This restriction ends ${new Date(accountStatus.ends_at).toLocaleString()}.`
										: " No end date has been set."}
								</Text>
							</View>
						</View>
					</View>
				)}
				{!suspended && (
					<Section title="Your activity">
						<AccountRow
							icon="file-document-multiple-outline"
							title="My posts"
							subtitle="View your posts and archive"
							onPress={() => router.push("/(dashboard)/my-posts")}
							last={!isAdmin}
						/>
						{isAdmin && (
							<AccountRow
								icon="format-list-checks"
								title="My requests"
								subtitle="Requests you sent and received"
								onPress={() => router.push("/(dashboard)/my-requests")}
							/>
						)}
						{isAdmin && (
							<AccountRow
								icon="flag-outline"
								title="My reports"
								subtitle="View reports and administrator replies"
								onPress={() => router.push("/(dashboard)/my-reports")}
								last
							/>
						)}
					</Section>
				)}
				{!suspended && (
					<Section title="Account & security">
						<AccountRow
							icon="card-account-phone-outline"
							title="Contact details"
							subtitle="Contact number and Messenger"
							onPress={() => router.push("/(dashboard)/contact-details")}
						/>
						<AccountRow
							icon="shield-key-outline"
							title="Two-factor authentication"
							subtitle="Manage authenticators"
							onPress={() => router.push("/(dashboard)/two-factor")}
						/>
						<AccountRow icon="lock-outline" title="Change password" onPress={() => router.push("/(dashboard)/change-password")} />
						<AccountRow
							icon="devices"
							title="Active sessions"
							subtitle="Manage signed-in devices"
							onPress={() => router.push("/(dashboard)/sessions")}
						/>
						<AccountRow
							icon="shield-account-outline"
							title="Blocked users"
							onPress={() => router.push("/(dashboard)/blocked-users")}
							last={isAdmin}
						/>
						{!isAdmin && (
							<AccountRow
								icon="flag-outline"
								title="My reports"
								subtitle="View reports and administrator replies"
								onPress={() => router.push("/(dashboard)/my-reports")}
								last
							/>
						)}
					</Section>
				)}
				{!suspended && (
					<Section title="Preferences">
						<AccountRow
							icon="bell-outline"
							title="Phone notifications"
							subtitle={pushLabel}
							onPress={() => openDialog("notifications")}
							last
						/>
					</Section>
				)}
				<Section title="Help & information">
					{!suspended && (
						<AccountRow
							icon="compass-outline"
							title="App walkthrough"
							subtitle="Explore how to find and return items"
							onPress={() => walkthrough?.replay()}
						/>
					)}
					{!suspended && (
						<AccountRow
							icon="bug-outline"
							title="Report a bug"
							subtitle="Report crashes or app issues"
							onPress={() => router.push("/(dashboard)/report-bug")}
						/>
					)}
					<AccountRow icon="book-open-page-variant-outline" title="Claiming guidance" onPress={() => openDialog("guidance")} />
					<AccountRow
						icon="file-document-outline"
						title="Terms and Conditions"
						onPress={() => {
							setPolicyDocument("terms");
							setShowTerms(true);
						}}
					/>
					<AccountRow
						icon="shield-lock-outline"
						title="Privacy Notice"
						onPress={() => {
							setPolicyDocument("privacy");
							setShowTerms(true);
						}}
					/>
					<AccountRow
						icon="information-outline"
						title="About"
						subtitle={`Version ${Constants.expoConfig?.version || "Unavailable"}`}
						onPress={() => router.push("/(dashboard)/about")}
						last
					/>
				</Section>
				<TouchableOpacity
					accessibilityRole="button"
					onPress={() => openDialog("logout")}
					style={{
						minHeight: 52,
						marginTop: 24,
						borderWidth: 1,
						borderColor: "#e7c4bf",
						borderRadius: 14,
						flexDirection: "row",
						alignItems: "center",
						justifyContent: "center",
						gap: 8,
					}}>
					<MaterialCommunityIcons name="logout" size={20} color="#a63429" />
					<Text style={{ color: "#a63429", fontWeight: "700" }}>Log out</Text>
				</TouchableOpacity>
			</ScrollView>
			<TermsModal visible={showTerms} document={policyDocument} onClose={() => setShowTerms(false)} />
			<Modal transparent visible={!!dialog} animationType="fade" onRequestClose={() => !busy && !pushBusy && setDialog("")}>
				<View style={{ flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#0008" }}>
					<View style={[ui.card, { padding: 20 }]}>
						<Text style={ui.heading}>
							{dialog === "logout" ? "Log out?" : dialog === "notifications" ? "Phone notifications" : "Claiming guidance"}
						</Text>
						<Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>
							{dialog === "logout"
								? "You will need to log in again to access your account."
								: dialog === "notifications"
									? pushState === "enabled"
										? "Turn off phone alerts on this device? Your in-app notification inbox will still work."
										: pushState === "development-build-required"
											? "Phone alerts require a development build. In-app notifications remain available."
											: pushState === "unsupported"
												? "Phone alerts are available in the mobile app. In-app notifications remain available."
												: "Receive phone alerts for requests, handovers and messages. The alert will not include message contents."
									: "For a found item, ask the claimant to describe a detail not shown in the post. Arrange a safe handover, then both participants confirm it in Requests."}
						</Text>
						{!!error && (
							<Text style={ui.error} accessibilityLiveRegion="polite">
								{error}
							</Text>
						)}
						{dialog === "logout" && (
							<TouchableOpacity style={ui.button} disabled={busy} onPress={signOut} accessibilityRole="button">
								<Text style={ui.buttonText}>{busy ? "Logging out..." : "Log out"}</Text>
							</TouchableOpacity>
						)}
						{dialog === "notifications" && pushState !== "development-build-required" && pushState !== "unsupported" && (
							<TouchableOpacity
								style={ui.button}
								disabled={pushBusy || pushState === "checking"}
								onPress={togglePhone}
								accessibilityRole="button">
								<Text style={ui.buttonText}>
									{pushBusy ? "Please wait..." : pushState === "enabled" ? "Turn off" : "Enable notifications"}
								</Text>
							</TouchableOpacity>
						)}
						<TouchableOpacity
							style={[ui.outline, { marginTop: 10 }]}
							onPress={() => setDialog("")}
							disabled={busy || pushBusy}
							accessibilityRole="button">
							<Text>
								{dialog === "guidance" ||
								(dialog === "notifications" && (pushState === "development-build-required" || pushState === "unsupported"))
									? "Close"
									: "Cancel"}
							</Text>
						</TouchableOpacity>
					</View>
				</View>
			</Modal>
		</View>
	);
}
