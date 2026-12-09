import { useCallback, useRef, useState } from "react";
import { FlatList, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PageHeader } from "../../../../components/AccountUI";
import { BugSeverityBadge, BugStatusBadge } from "../../../../components/admin/AdminBadges";
import { C, EmptyState, ui } from "../../../../components/AppUI";
import { PostListSkeleton } from "../../../../components/MotionUI";
import { useIsAdmin } from "../../../../hooks/useIsAdmin";
import { BUG_SEVERITIES, BUG_STATUSES, bugCategoryLabel, bugSeverityLabel, bugStatusLabel, personName } from "../../../../lib/admin";
import { errorMessage } from "../../../../lib/errors";
import { supabase } from "../../../../lib/supabase";

const PAGE_SIZE = 30;

function FilterRow({ title, options, value, onChange }) {
	return (
		<View style={{ marginBottom: 12 }}>
			<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", marginBottom: 6 }]}>{title}</Text>
			<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", gap: 8 }}>
				{options.map((option) => {
					const selected = value === option.value;
					return (
						<TouchableOpacity
							key={option.value || "all"}
							accessibilityRole="button"
							accessibilityState={{ selected }}
							onPress={() => onChange(option.value)}
							style={{
								minHeight: 36,
								paddingHorizontal: 12,
								borderRadius: 18,
								borderWidth: 1,
								borderColor: selected ? C.green : C.line,
								backgroundColor: selected ? C.green : C.card,
								justifyContent: "center",
							}}>
							<Text style={{ color: selected ? "white" : C.text, fontWeight: "700", fontSize: 13 }}>{option.label}</Text>
						</TouchableOpacity>
					);
				})}
			</ScrollView>
		</View>
	);
}

export default function AdminBugReports() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const { isAdmin, loading: adminLoading, error: adminError } = useIsAdmin();
	const [status, setStatus] = useState(null);
	const [severity, setSeverity] = useState(null);
	const [search, setSearch] = useState("");
	const [items, setItems] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [page, setPage] = useState(0);
	const [more, setMore] = useState(false);
	const revision = useRef(0);

	const load = useCallback(
		async (next = 0) => {
			if (!isAdmin) return;
			const request = ++revision.current;
			setLoading(true);
			setError("");
			try {
				const { data, error: err } = await supabase.rpc("admin_list_bug_reports", {
					p_status: status,
					p_severity: severity,
					p_search: search.trim() || null,
					p_offset: next * PAGE_SIZE,
					p_limit: PAGE_SIZE,
				});
				if (err) throw err;
				if (request !== revision.current) return;
				const rows = data || [];
				setItems((prev) => (next ? [...prev, ...rows] : rows));
				setPage(next);
				setMore(rows.length === PAGE_SIZE);
			} catch (e) {
				if (request === revision.current) setError(errorMessage(e, "Could not load bug reports."));
			} finally {
				if (request === revision.current) setLoading(false);
			}
		},
		[isAdmin, search, severity, status],
	);

	useFocusEffect(
		useCallback(() => {
			if (!adminLoading && isAdmin) load(0);
			return () => {
				revision.current++;
			};
		}, [adminLoading, isAdmin, load]),
	);

	const denied = !adminLoading && !isAdmin;
	const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(dashboard)/admin"));

	return (
		<View style={ui.page}>
			<FlatList
				data={denied ? [] : items}
				keyExtractor={(item) => item.id}
				refreshing={loading && items.length > 0 && page === 0}
				onRefresh={() => load(0)}
				contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }]}
				ListHeaderComponent={
					<>
						<PageHeader title="Bug reports" onBack={goBack} />
						{!!adminError && <Text style={ui.error}>{adminError}</Text>}
						{denied ? (
							<View style={[ui.card, { padding: 18 }]}>
								<Text style={ui.heading}>Administrator access required</Text>
								<Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list.</Text>
							</View>
						) : (
							<>
								<TextInput
									value={search}
									onChangeText={setSearch}
									onSubmitEditing={() => load(0)}
									returnKeyType="search"
									placeholder="Search summary, details, or reporter email"
									accessibilityLabel="Search bug reports"
									style={[ui.input, { marginBottom: 12 }]}
								/>
								<FilterRow
									title="STATUS"
									value={status}
									onChange={setStatus}
									options={[{ value: null, label: "All statuses" }, ...BUG_STATUSES.map((v) => ({ value: v, label: bugStatusLabel[v] }))]}
								/>
								<FilterRow
									title="SEVERITY"
									value={severity}
									onChange={setSeverity}
									options={[{ value: null, label: "All severities" }, ...BUG_SEVERITIES.map((v) => ({ value: v, label: bugSeverityLabel[v] }))]}
								/>
								{!!error && (
									<View>
										<Text style={ui.error} accessibilityLiveRegion="polite">
											{error}
										</Text>
										<TouchableOpacity accessibilityRole="button" onPress={() => load(0)} style={[ui.outline, { marginBottom: 12 }]}>
											<Text style={{ color: C.green, fontWeight: "700" }}>Try again</Text>
										</TouchableOpacity>
									</View>
								)}
							</>
						)}
					</>
				}
				renderItem={({ item }) => {
					const reporter = personName(
						{ first_name: item.reporter_first_name, last_name: item.reporter_last_name },
						item.reporter_email || "CVSU user",
					);
					return (
						<TouchableOpacity
							accessibilityRole="button"
							onPress={() => router.push({ pathname: "/(dashboard)/admin/bugs/[id]", params: { id: item.id } })}
							style={[ui.card, { padding: 15 }]}>
							<View style={[ui.row, { gap: 8, flexWrap: "wrap", marginBottom: 8 }]}>
								<BugStatusBadge status={item.status} />
								<BugSeverityBadge severity={item.severity} />
							</View>
							<Text style={[ui.heading, { fontSize: 16 }]}>{item.title}</Text>
							<Text style={[ui.muted, { marginTop: 6, fontSize: 13 }]}>
								{bugCategoryLabel[item.category] || item.category} · {reporter} · {new Date(item.created_at).toLocaleDateString()}
							</Text>
							{(item.platform || item.app_version) && (
								<Text style={[ui.muted, { marginTop: 3, fontSize: 12 }]}>
									{[item.platform, item.app_version ? `v${item.app_version}` : null].filter(Boolean).join(" · ")}
								</Text>
							)}
						</TouchableOpacity>
					);
				}}
				ListEmptyComponent={
					denied ? null : loading && !items.length ? (
						<PostListSkeleton variant="request-detail" count={3} />
					) : !error ? (
						<EmptyState icon="bug-outline" title="No bug reports" description="Bug reports submitted by users will appear here." />
					) : null
				}
				ListFooterComponent={
					more && items.length > 0 ? (
						<TouchableOpacity accessibilityRole="button" disabled={loading} onPress={() => load(page + 1)} style={[ui.outline, { marginTop: 4 }]}>
							<Text style={{ color: C.green, fontWeight: "700" }}>{loading ? "Loading..." : "Load more"}</Text>
						</TouchableOpacity>
					) : null
				}
			/>
		</View>
	);
}
