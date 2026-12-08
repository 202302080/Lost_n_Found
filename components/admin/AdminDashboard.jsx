import { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle, Line, Polyline } from "react-native-svg";
import { PageHeader } from "../AccountUI";
import AdminActionTile from "./AdminActionTile";
import { CasePriorityBadge, CaseSourceBadge, CaseStatusBadge } from "./AdminBadges";
import { C, ui } from "../AppUI";
import { PostListSkeleton } from "../MotionUI";
import { useIsAdmin } from "../../hooks/useIsAdmin";
import { useUser } from "../../hooks/useUser";
import { useNotifications } from "../../contexts/NotificationsContext";
import { auditActionLabel, caseSourceLabel } from "../../lib/admin";
import { errorMessage } from "../../lib/errors";
import { useTabletLayout } from "../../lib/tabletLayout";
import { supabase } from "../../lib/supabase";

const RANGES = [7, 30, 90];
const ACTIVITY_ICONS = {
	admin: "shield-checkmark-outline",
	user: "person-add-outline",
	post: "document-text-outline",
	claim: "swap-horizontal-outline",
};

function percent(value) {
	return `${Math.round((Number(value) || 0) * 100)}%`;
}

function when(value) {
	if (!value) return "";
	const date = new Date(value);
	const now = new Date();
	return date.toDateString() === now.toDateString()
		? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
		: date.toLocaleDateString();
}

function SectionTitle({ children, subtitle }) {
	return (
		<View style={{ marginTop: 22, marginBottom: 10 }}>
			<Text accessibilityRole="header" style={[ui.heading, { fontSize: 18 }]}>
				{children}
			</Text>
			{!!subtitle && <Text style={[ui.muted, { fontSize: 13, marginTop: 3, lineHeight: 19 }]}>{subtitle}</Text>}
		</View>
	);
}

function RangeSelector({ value, onChange }) {
	return (
		<View style={{ flexDirection: "row", gap: 8, marginBottom: 16 }}>
			{RANGES.map((days) => {
				const selected = value === days;
				return (
					<TouchableOpacity
						key={days}
						accessibilityRole="button"
						accessibilityLabel={`Show the last ${days} days`}
						accessibilityState={{ selected }}
						onPress={() => onChange(days)}
						style={{
							flex: 1,
							minHeight: 40,
							borderRadius: 20,
							borderWidth: 1,
							borderColor: selected ? C.green : C.line,
							backgroundColor: selected ? C.green : C.card,
							alignItems: "center",
							justifyContent: "center",
						}}>
						<Text style={{ color: selected ? "white" : C.text, fontWeight: "700", fontSize: 13 }}>{days} days</Text>
					</TouchableOpacity>
				);
			})}
		</View>
	);
}

function StatCard({ icon, label, value, hint, tone = "green" }) {
	const palette = {
		green: { fg: C.green, bg: C.sage },
		orange: { fg: "#8b390d", bg: C.orange },
		red: { fg: "#a63429", bg: "#f4d9d6" },
		grey: { fg: C.muted, bg: "#ececea" },
	}[tone] || { fg: C.green, bg: C.sage };
	return (
		<View
			accessibilityLabel={`${label}: ${value}${hint ? `. ${hint}` : ""}`}
			style={[ui.card, { flexGrow: 1, flexBasis: 140, minWidth: 140, padding: 14, marginBottom: 0 }]}>
			<View
				style={{
					width: 34,
					height: 34,
					borderRadius: 10,
					backgroundColor: palette.bg,
					alignItems: "center",
					justifyContent: "center",
					marginBottom: 10,
				}}>
				<Ionicons name={icon} size={18} color={palette.fg} />
			</View>
			<Text style={{ color: C.text, fontSize: 24, fontWeight: "800" }}>{value ?? 0}</Text>
			<Text style={[ui.muted, { fontSize: 12, fontWeight: "600", marginTop: 2 }]}>{label}</Text>
			{!!hint && <Text style={[ui.muted, { fontSize: 11, marginTop: 4 }]}>{hint}</Text>}
		</View>
	);
}

function MetricBar({ label, value, total, tone = C.green }) {
	const safeTotal = Number(total) || 0;
	const safeValue = Number(value) || 0;
	const ratio = safeTotal > 0 ? Math.max(0, Math.min(1, safeValue / safeTotal)) : 0;
	return (
		<View style={{ marginTop: 12 }}>
			<View style={[ui.row, { justifyContent: "space-between", gap: 8, marginBottom: 5 }]}>
				<Text style={{ color: C.text, fontWeight: "600", fontSize: 13, flexShrink: 1 }}>{label}</Text>
				<Text style={[ui.muted, { fontSize: 12 }]}>
					{safeValue} of {safeTotal} · {percent(ratio)}
				</Text>
			</View>
			<View style={{ height: 7, borderRadius: 4, backgroundColor: C.group, overflow: "hidden" }}>
				<View style={{ width: `${ratio * 100}%`, height: "100%", backgroundColor: tone }} />
			</View>
		</View>
	);
}

function CountPill({ label, value }) {
	return (
		<View style={{ flexGrow: 1, flexBasis: 100, minWidth: 100, backgroundColor: C.group, borderRadius: 10, padding: 10 }}>
			<Text style={{ color: C.text, fontWeight: "800", fontSize: 18 }}>{value ?? 0}</Text>
			<Text style={[ui.muted, { fontSize: 11, fontWeight: "600", marginTop: 2 }]}>{label}</Text>
		</View>
	);
}

function TrendChart({ trend, range }) {
	const [width, setWidth] = useState(0);
	const rows = Array.isArray(trend) ? trend : [];
	const height = 176;
	const pad = { top: 14, right: 10, bottom: 12, left: 10 };
	const series = [
		{ key: "posts", label: "Posts", color: C.green },
		{ key: "claims", label: "Requests", color: "#b06b24" },
		{ key: "reports", label: "Reports", color: "#a63429" },
	];
	const maxValue = Math.max(1, ...rows.flatMap((row) => series.map((item) => Number(row[item.key]) || 0)));
	const innerWidth = Math.max(0, width - pad.left - pad.right);
	const innerHeight = height - pad.top - pad.bottom;
	const x = (index) => (rows.length <= 1 ? pad.left + innerWidth / 2 : pad.left + (index / (rows.length - 1)) * innerWidth);
	const y = (value) => pad.top + innerHeight - ((Number(value) || 0) / maxValue) * innerHeight;
	const total = rows.reduce((sum, row) => sum + (Number(row.posts) || 0) + (Number(row.claims) || 0) + (Number(row.reports) || 0), 0);

	return (
		<View style={[ui.card, { padding: 14 }]}>
			<View style={[ui.row, { justifyContent: "space-between", marginBottom: 8 }]}>
				<Text style={[ui.heading, { fontSize: 16 }]}>Activity</Text>
				<Text style={[ui.muted, { fontSize: 12 }]}>Last {range} days</Text>
			</View>
			<View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ width: "100%" }}>
				{width > 0 && (
					<Svg width={width} height={height} accessible={false}>
						{[0, 0.5, 1].map((fraction) => {
							const lineY = pad.top + innerHeight * fraction;
							return <Line key={fraction} x1={pad.left} x2={width - pad.right} y1={lineY} y2={lineY} stroke={C.line} strokeWidth={1} />;
						})}
						{series.map((item) => (
							<Polyline
								key={item.key}
								points={rows.map((row, index) => `${x(index)},${y(row[item.key])}`).join(" ")}
								fill="none"
								stroke={item.color}
								strokeWidth={2.5}
								strokeLinejoin="round"
								strokeLinecap="round"
							/>
						))}
						{rows.length > 0 &&
							series.map((item) => (
								<Circle
									key={`${item.key}-last`}
									cx={x(rows.length - 1)}
									cy={y(rows[rows.length - 1][item.key])}
									r={3.5}
									fill={item.color}
								/>
							))}
					</Svg>
				)}
			</View>
			<View style={[ui.row, { justifyContent: "space-between", marginTop: 4 }]}>
				<Text style={[ui.muted, { fontSize: 11 }]}>{rows[0]?.date || ""}</Text>
				<Text style={[ui.muted, { fontSize: 11 }]}>{rows[rows.length - 1]?.date || ""}</Text>
			</View>
			<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 10 }}>
				{series.map((item) => (
					<View key={item.key} style={[ui.row, { gap: 6 }]}>
						<View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: item.color }} />
						<Text style={[ui.muted, { fontSize: 12 }]}>{item.label}</Text>
					</View>
				))}
			</View>
			{total === 0 && <Text style={[ui.muted, { marginTop: 8, fontSize: 12 }]}>No activity in this range yet.</Text>}
		</View>
	);
}

function activityTitle(item) {
	if (item.kind === "admin") return auditActionLabel[item.action] || item.title || "Administrator action";
	if (item.kind === "user") return `${item.title || "CVSU user"} joined`;
	if (item.kind === "post") return item.title || "New item report";
	if (item.kind === "claim") return item.title || "New request";
	return item.title || "System activity";
}

function activitySubtitle(item) {
	if (item.kind === "admin") return [item.actor_name || "Administrator", item.detail].filter(Boolean).join(" · ");
	if (item.kind === "user") return "New account";
	if (item.kind === "post") return [item.detail, item.actor_name].filter(Boolean).join(" · ");
	if (item.kind === "claim") return ["New request", item.actor_name].filter(Boolean).join(" · ");
	return item.actor_name || "";
}

export default function AdminDashboard({ mode = "full" }) {
	const compact = mode === "tab";
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const L = useTabletLayout({ maxWidth: 868 });
	const { user } = useUser();
	const { unread } = useNotifications();
	const { isAdmin, loading: adminLoading, error: adminError, refresh: refreshAdmin } = useIsAdmin();
	const [range, setRange] = useState(30);
	const [payload, setPayload] = useState(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const revision = useRef(0);

	const load = useCallback(async () => {
		if (!isAdmin) return;
		const request = ++revision.current;
		setLoading(true);
		setError("");
		try {
			const { data, error: err } = await supabase.rpc("admin_dashboard_overview", { p_days: range });
			if (err) throw err;
			if (request !== revision.current) return;
			setPayload(data);
		} catch (e) {
			if (request === revision.current) setError(errorMessage(e, "Could not load the administrator overview. Please try again."));
		} finally {
			if (request === revision.current) setLoading(false);
		}
	}, [isAdmin, range]);

	useFocusEffect(
		useCallback(() => {
			if (!adminLoading && isAdmin) load();
			return () => {
				revision.current++;
			};
		}, [adminLoading, isAdmin, load]),
	);

	const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(dashboard)/profile"));
	const denied = !adminLoading && !isAdmin;
	const totals = payload?.totals || {};
	const recovery = payload?.recovery || {};
	const byType = payload?.by_type || { lost: {}, found: {} };
	const byStatus = payload?.by_status || {};
	const claimsByStatus = payload?.claims_by_status || {};
	const recentReports = payload?.recent_reports || [];
	const recentActivity = payload?.recent_activity || [];
	const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || "CVSU user";
	const hour = new Date().getHours();
	const greeting = hour < 12 ? "Good morning," : hour < 18 ? "Good afternoon," : "Good evening,";
	const waitingReports = (Number(totals.pending_reports) || 0) + (Number(totals.in_review_reports) || 0);

	const stats = {
		users: { icon: "people-outline", label: "Registered users", value: totals.users, hint: `+${totals.new_users ?? 0} in ${range} days` },
		lost: {
			icon: "search-outline",
			label: "Lost reports",
			value: totals.lost_posts,
			hint: `${byType.lost?.active ?? 0} still active`,
			tone: "orange",
		},
		found: {
			icon: "checkmark-done-outline",
			label: "Found reports",
			value: totals.found_posts,
			hint: `${byType.found?.active ?? 0} still active`,
		},
		recovered: {
			icon: "ribbon-outline",
			label: "Recovered items",
			value: totals.returned_posts,
			hint: `${percent(recovery.overall)} recovery rate`,
		},
		pendingReports: {
			icon: "flag-outline",
			label: "Pending reports",
			value: totals.pending_reports,
			hint: `${totals.in_review_reports ?? 0} in review`,
			tone: "red",
		},
		pendingClaims: {
			icon: "git-pull-request-outline",
			label: "Pending claims",
			value: totals.pending_claims,
			hint: `${totals.cancelled_claims ?? 0} cancelled`,
			tone: "orange",
		},
		approved: {
			icon: "checkmark-circle-outline",
			label: "Approved claims",
			value: totals.approved_claims,
			hint: `${totals.completed_claims ?? 0} completed`,
		},
		rejected: {
			icon: "close-circle-outline",
			label: "Rejected claims",
			value: totals.rejected_claims,
			hint: `${totals.claims ?? 0} requests total`,
			tone: "grey",
		},
	};
	const visibleStats = compact
		? [stats.pendingReports, stats.pendingClaims, stats.recovered, stats.users]
		: [stats.users, stats.lost, stats.found, stats.recovered, stats.pendingReports, stats.pendingClaims, stats.approved, stats.rejected];
	const tools = [
		{
			icon: "shield-checkmark-outline",
			title: "Moderation",
			subtitle: "Review reports, appeals and account restrictions.",
			onPress: () => router.push("/(dashboard)/admin/moderation"),
		},
		{ icon: "people-outline", title: "Users", subtitle: "Accounts, roles and access.", onPress: () => router.push("/(dashboard)/admin/users") },
		{
			icon: "cube-outline",
			title: "Items",
			subtitle: "Search and moderate item reports.",
			onPress: () => router.push("/(dashboard)/admin/items"),
		},
		{
			icon: "swap-horizontal-outline",
			title: "Requests",
			subtitle: "Review requests and initial responses.",
			onPress: () => router.push("/(dashboard)/admin/requests"),
		},
		{ icon: "notifications-outline", title: "Notifications", subtitle: "Announcements and delivery status.", badge: "Soon" },
		{ icon: "bar-chart-outline", title: "Reports", subtitle: "Summaries, exports and trends.", badge: "Soon" },
		{ icon: "lock-closed-outline", title: "Security", subtitle: "Sessions, logins and suspicious activity.", badge: "Soon" },
		{
			icon: "list-outline",
			title: "Audit log",
			subtitle: "Every administrative action.",
			onPress: () => router.push("/(dashboard)/admin/audit"),
		},
	];

	return (
		<ScrollView
			style={ui.page}
			contentContainerStyle={[
				ui.content,
				{ paddingTop: compact ? 18 : 0, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 },
				L.contentStyle,
			]}>
			{compact ? (
				<>
					<View style={[ui.row, { marginBottom: 14, gap: 12, minHeight: 56 }]}>
						<View style={{ flex: 1, minWidth: 0 }}>
							<Text style={{ color: C.muted, fontSize: 14 }}>{greeting}</Text>
							<View style={[ui.row, { gap: 8, flexWrap: "wrap", marginTop: 3 }]}>
								<Text accessibilityRole="header" style={[ui.title, { fontSize: 24, flexShrink: 1 }]} numberOfLines={2}>
									{displayName}
								</Text>
								<View
									style={{
										backgroundColor: C.sage,
										borderRadius: 8,
										paddingHorizontal: 9,
										paddingVertical: 4,
										alignSelf: "center",
									}}>
									<Text style={{ color: C.green, fontWeight: "700", fontSize: 11 }}>ADMINISTRATOR</Text>
								</View>
							</View>
						</View>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={unread > 0 ? `Alerts, ${unread} unread` : "Alerts"}
							onPress={() => router.navigate("/(dashboard)/notifications")}
							android_ripple={{ color: "#20573324", borderless: false }}
							style={({ pressed }) => ({
								width: 48,
								height: 48,
								borderRadius: 24,
								overflow: "hidden",
								alignItems: "center",
								justifyContent: "center",
								backgroundColor: pressed ? "#20573314" : "transparent",
							})}>
							<Ionicons name="notifications-outline" size={25} color={C.green} />
							{unread > 0 && (
								<View
									style={{
										position: "absolute",
										top: 3,
										right: 2,
										minWidth: 18,
										height: 18,
										paddingHorizontal: 3,
										borderRadius: 9,
										backgroundColor: "#b84230",
										alignItems: "center",
										justifyContent: "center",
									}}>
									<Text allowFontScaling={false} style={{ color: "white", fontSize: 10, fontWeight: "700" }}>
										{unread > 99 ? "99+" : unread}
									</Text>
								</View>
							)}
						</Pressable>
					</View>
					<Text style={[ui.muted, { lineHeight: 21, marginBottom: 16 }]}>
						Live counts, trends and recent activity. Only administrators can see this overview.
					</Text>
				</>
			) : (
				<>
					<PageHeader title="Administration" onBack={goBack} />
					<Text style={[ui.muted, { lineHeight: 21, marginBottom: 16 }]}>
						A live view of Found IT! accounts, reports, requests and recovery. Only administrators can open this area.
					</Text>
				</>
			)}
			{!!adminError && (
				<Text style={ui.error} accessibilityLiveRegion="polite">
					{adminError}
				</Text>
			)}
			{denied && (
				<View style={[ui.card, { padding: 18, marginTop: 8 }]}>
					<View style={[ui.row, { gap: 10, alignItems: "flex-start" }]}>
						<Ionicons name="shield-checkmark-outline" size={24} color={C.green} />
						<View style={{ flex: 1 }}>
							<Text style={ui.heading}>Administrator access required</Text>
							<Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>
								This account is not on the administrator list. Ask a project owner to add it with the Supabase SQL editor.
							</Text>
						</View>
					</View>
					<TouchableOpacity accessibilityRole="button" onPress={refreshAdmin} style={[ui.outline, { marginTop: 14 }]}>
						<Text style={{ color: C.green, fontWeight: "700" }}>Check again</Text>
					</TouchableOpacity>
				</View>
			)}
			{!denied && (
				<>
					<RangeSelector value={range} onChange={setRange} />
					{loading && !!payload && (
						<Text style={[ui.muted, { fontSize: 12, marginBottom: 10 }]} accessibilityLiveRegion="polite">
							Refreshing overview...
						</Text>
					)}
					{!!error && (
						<View>
							<Text style={ui.error} accessibilityLiveRegion="polite">
								{error}
							</Text>
							<TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={load}>
								<Text style={{ color: C.green, fontWeight: "700" }}>Try again</Text>
							</TouchableOpacity>
						</View>
					)}
					{!payload && loading && !error ? <PostListSkeleton count={2} variant="request" /> : null}
					{payload && (
						<>
							<SectionTitle subtitle="">Overview</SectionTitle>
							<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
								{visibleStats.map((stat) => (
									<StatCard key={stat.label} {...stat} />
								))}
							</View>
							{compact && waitingReports > 0 && (
								<TouchableOpacity
									accessibilityRole="button"
									onPress={() => router.push("/(dashboard)/admin/moderation")}
									style={[ui.card, { padding: 15, marginTop: 12, borderColor: "#e7c4bf", backgroundColor: "#fdf3f1" }]}>
									<View style={[ui.row, { gap: 10 }]}>
										<View
											style={{
												width: 34,
												height: 34,
												borderRadius: 10,
												backgroundColor: "#f4d9d6",
												alignItems: "center",
												justifyContent: "center",
											}}>
											<Ionicons name="alert-circle-outline" size={19} color="#a63429" />
										</View>
										<View style={{ flex: 1, minWidth: 0 }}>
											<Text style={{ color: C.text, fontWeight: "700", fontSize: 14 }}>Needs attention</Text>
											<Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]}>
												{waitingReports} report{waitingReports === 1 ? "" : "s"} waiting for review.
											</Text>
										</View>
										<Ionicons name="chevron-forward" size={18} color={C.muted} />
									</View>
								</TouchableOpacity>
							)}

							<SectionTitle subtitle="">Recovery rate</SectionTitle>
							<View style={[ui.card, { padding: 15 }]}>
								<View style={[ui.row, { justifyContent: "space-between" }]}>
									<Text style={[ui.heading, { fontSize: 16 }]}>Overall</Text>
									<Text style={{ color: C.green, fontWeight: "800", fontSize: 24 }}>{percent(recovery.overall)}</Text>
								</View>
								<Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]}>
									{totals.returned_posts ?? 0} of {totals.posts ?? 0} reports marked returned.
								</Text>
								<MetricBar label="Lost items" value={byType.lost?.returned} total={byType.lost?.total} />
								<MetricBar label="Found items" value={byType.found?.returned} total={byType.found?.total} tone="#b06b24" />
							</View>

							<SectionTitle>Trends</SectionTitle>
							<TrendChart trend={payload.trend} range={range} />

							{!compact && (
								<>
									<SectionTitle subtitle="">Breakdown</SectionTitle>
									<View style={[ui.card, { padding: 15 }]}>
										<MetricBar label="Lost item reports" value={byType.lost?.total} total={totals.posts} />
										<MetricBar label="Found item reports" value={byType.found?.total} total={totals.posts} tone="#b06b24" />
										<View style={{ height: 1, backgroundColor: C.line, marginVertical: 14 }} />
										<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
											<CountPill label="Active posts" value={byStatus.active} />
											<CountPill label="Returned posts" value={byStatus.returned} />
											<CountPill label="Hidden posts" value={byStatus.hidden} />
											<CountPill label="Pending" value={claimsByStatus.pending} />
											<CountPill label="Accepted" value={claimsByStatus.accepted} />
											<CountPill label="Completed" value={claimsByStatus.completed} />
											<CountPill label="Rejected" value={claimsByStatus.rejected} />
											<CountPill label="Cancelled" value={claimsByStatus.cancelled} />
										</View>
									</View>
								</>
							)}

							<SectionTitle subtitle="">Recent reports</SectionTitle>
							<View style={[ui.card, { padding: 0, overflow: "hidden" }]}>
								{recentReports.length === 0 ? (
									<Text style={[ui.muted, { padding: 15 }]}>No reports yet.</Text>
								) : (
									recentReports.map((item, index) => (
										<TouchableOpacity
											key={item.id}
											accessibilityRole="button"
											accessibilityLabel={`${caseSourceLabel[item.source_kind] || "Moderation case"}: ${item.subject || "Moderation case"}`}
											onPress={() => router.push({ pathname: "/(dashboard)/admin/case/[id]", params: { id: item.id } })}
											style={{ padding: 14, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: C.line }}>
											<View style={[ui.row, { gap: 6, flexWrap: "wrap", marginBottom: 7 }]}>
												<CaseStatusBadge status={item.status} />
												<CasePriorityBadge priority={item.priority} />
												<CaseSourceBadge source={item.source_kind} />
											</View>
											<Text style={{ color: C.text, fontWeight: "700", fontSize: 15 }} numberOfLines={1}>
												{item.subject || "Moderation case"}
											</Text>
											<View style={[ui.row, { justifyContent: "space-between", gap: 8, marginTop: 5 }]}>
												<Text style={[ui.muted, { fontSize: 12, flex: 1 }]} numberOfLines={1}>
													Reported by {item.reporter_name || "CVSU user"}
												</Text>
												<Text style={[ui.muted, { fontSize: 12 }]}>{when(item.created_at)}</Text>
											</View>
										</TouchableOpacity>
									))
								)}
							</View>
							<TouchableOpacity
								accessibilityRole="button"
								onPress={() => router.push("/(dashboard)/admin/moderation")}
								style={[ui.outline, { marginTop: 10 }]}>
								<Text style={{ color: C.green, fontWeight: "700" }}>Open moderation queue</Text>
							</TouchableOpacity>

							<SectionTitle subtitle="">Recent activity</SectionTitle>
							<View style={[ui.card, { padding: 14 }]}>
								{recentActivity.length === 0 ? (
									<Text style={ui.muted}>No activity yet.</Text>
								) : (
									recentActivity.map((item, index) => (
										<View
											key={`${item.kind}-${index}-${item.created_at}`}
											style={{
												flexDirection: "row",
												gap: 10,
												paddingVertical: 9,
												borderTopWidth: index === 0 ? 0 : 1,
												borderTopColor: C.line,
											}}>
											<View
												style={{
													width: 32,
													height: 32,
													borderRadius: 9,
													backgroundColor: C.sage,
													alignItems: "center",
													justifyContent: "center",
												}}>
												<Ionicons name={ACTIVITY_ICONS[item.kind] || "ellipse-outline"} size={16} color={C.green} />
											</View>
											<View style={{ flex: 1, minWidth: 0 }}>
												<Text style={{ color: C.text, fontWeight: "600", fontSize: 13 }} numberOfLines={1}>
													{activityTitle(item)}
												</Text>
												<Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]} numberOfLines={1}>
													{activitySubtitle(item)}
												</Text>
											</View>
											<Text style={[ui.muted, { fontSize: 11, alignSelf: "flex-start" }]}>{when(item.created_at)}</Text>
										</View>
									))
								)}
							</View>

							{compact ? (
								<TouchableOpacity
									accessibilityRole="button"
									onPress={() => router.push("/(dashboard)/admin")}
									style={[ui.outline, { marginTop: 12 }]}>
									<Text style={{ color: C.green, fontWeight: "700" }}>Open full administration</Text>
								</TouchableOpacity>
							) : (
								<>
									<SectionTitle subtitle="Moderation, items, requests and accounts are available now. The remaining tools arrive in later phases.">
										Administrator tools
									</SectionTitle>
									<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
										{tools.map((tool) => (
											<AdminActionTile key={tool.title} {...tool} />
										))}
									</View>
								</>
							)}
						</>
					)}
				</>
			)}
		</ScrollView>
	);
}
