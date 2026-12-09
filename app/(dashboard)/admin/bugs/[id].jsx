import { useCallback, useEffect, useRef, useState } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { PageHeader } from "../../../../components/AccountUI";
import { BugSeverityBadge, BugStatusBadge } from "../../../../components/admin/AdminBadges";
import { C, ui } from "../../../../components/AppUI";
import { RequestDetailSkeleton } from "../../../../components/MotionUI";
import { useToast } from "../../../../components/Toast";
import { useIsAdmin } from "../../../../hooks/useIsAdmin";
import { BUG_SEVERITIES, BUG_STATUSES, bugCategoryLabel, bugSeverityLabel, bugStatusLabel, personName } from "../../../../lib/admin";
import { errorMessage } from "../../../../lib/errors";
import { supabase } from "../../../../lib/supabase";

function ChoiceRow({ label, value, onChange, options }) {
	return (
		<View style={{ marginBottom: 14 }}>
			<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", marginBottom: 8 }]}>{label}</Text>
			<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
				{options.map((option) => {
					const selected = value === option.value;
					return (
						<TouchableOpacity
							key={option.value}
							accessibilityRole="button"
							accessibilityState={{ selected }}
							onPress={() => onChange(option.value)}
							style={{
								minHeight: 38,
								paddingHorizontal: 12,
								borderRadius: 19,
								borderWidth: 1,
								borderColor: selected ? C.green : C.line,
								backgroundColor: selected ? C.green : C.card,
								justifyContent: "center",
							}}>
							<Text style={{ color: selected ? "white" : C.text, fontWeight: "700", fontSize: 13 }}>{option.label}</Text>
						</TouchableOpacity>
					);
				})}
			</View>
		</View>
	);
}

export default function AdminBugDetail() {
	const { id } = useLocalSearchParams();
	const router = useRouter();
	const toast = useToast();
	const { isAdmin, loading: adminLoading, error: adminError } = useIsAdmin();
	const [payload, setPayload] = useState(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [status, setStatus] = useState("open");
	const [severity, setSeverity] = useState("normal");
	const [resolutionNote, setResolutionNote] = useState("");
	const [formError, setFormError] = useState("");
	const [saving, setSaving] = useState(false);
	const revision = useRef(0);

	const load = useCallback(async () => {
		if (!isAdmin || typeof id !== "string") return;
		const request = ++revision.current;
		setLoading(true);
		setError("");
		try {
			const { data, error: err } = await supabase.rpc("admin_get_bug_report", { p_bug_id: id });
			if (err) throw err;
			if (request !== revision.current) return;
			setPayload(data);
			setStatus(data.bug.status);
			setSeverity(data.bug.severity);
			setResolutionNote(data.bug.resolution_note || "");
			setFormError("");
		} catch (e) {
			if (request === revision.current) setError(errorMessage(e, "Could not load this bug report."));
		} finally {
			if (request === revision.current) setLoading(false);
		}
	}, [id, isAdmin]);

	useEffect(() => {
		if (!adminLoading && isAdmin) load();
	}, [adminLoading, isAdmin, load]);

	useEffect(
		() => () => {
			revision.current++;
		},
		[],
	);

	async function save() {
		const bug = payload?.bug;
		if (!bug || saving) return;
		setSaving(true);
		setFormError("");
		try {
			const { data, error: err } = await supabase.rpc("admin_update_bug_report", {
				p_bug_id: bug.id,
				p_expected_version: bug.version,
				p_status: status,
				p_severity: severity,
				p_resolution_note: resolutionNote.trim() || null,
			});
			if (err) throw err;
			setPayload(data);
			setStatus(data.bug.status);
			setSeverity(data.bug.severity);
			setResolutionNote(data.bug.resolution_note || "");
			toast("Bug report updated.");
		} catch (e) {
			const message = errorMessage(e, "Could not update this bug report.");
			setFormError(message);
			toast(message, "error");
			if (e?.message === "BUG_CONFLICT") await load();
		} finally {
			setSaving(false);
		}
	}

	const denied = !adminLoading && !isAdmin;
	const bug = payload?.bug;
	const reporter = payload?.reporter;
	const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(dashboard)/admin/bugs"));
	const deviceInfo = bug?.device_info || {};
	const envSummary = [
		bug?.platform || deviceInfo.os_name,
		deviceInfo.os_version,
		bug?.app_version ? `v${bug.app_version}` : null,
		deviceInfo.model,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
			<KeyboardAwareScrollView
				keyboardShouldPersistTaps="handled"
				bottomOffset={16}
				contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: 32, flexGrow: 1 }]}>
				<PageHeader title={loading && !payload ? "Bug report" : bug?.title || "Bug report"} onBack={goBack} />
				{!!adminError && <Text style={ui.error}>{adminError}</Text>}
				{denied && (
					<View style={[ui.card, { padding: 18 }]}>
						<Text style={ui.heading}>Administrator access required</Text>
						<Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list.</Text>
					</View>
				)}
				{loading && !payload && !denied ? <RequestDetailSkeleton /> : null}
				{!!error && (
					<View>
						<Text style={ui.error} accessibilityLiveRegion="polite">
							{error}
						</Text>
						<TouchableOpacity accessibilityRole="button" onPress={load} style={[ui.outline, { marginBottom: 12 }]}>
							<Text style={{ color: C.green, fontWeight: "700" }}>Try again</Text>
						</TouchableOpacity>
					</View>
				)}
				{bug && (
					<>
						<View style={[ui.row, { gap: 8, flexWrap: "wrap", marginBottom: 14 }]}>
							<BugStatusBadge status={bug.status} />
							<BugSeverityBadge severity={bug.severity} />
						</View>

						<View style={[ui.card, { padding: 15 }]}>
							<Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>{bug.title}</Text>
							<View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
								<Text style={ui.muted}>Reported by </Text>
								{reporter?.id ? (
									<TouchableOpacity
										accessibilityRole="button"
										onPress={() => router.push({ pathname: "/(dashboard)/admin/users/[id]", params: { id: reporter.id } })}
										style={{ minHeight: 44, justifyContent: "center" }}>
										<Text style={{ color: C.green, fontWeight: "700" }}>{personName(reporter, reporter.email)}</Text>
									</TouchableOpacity>
								) : (
									<Text style={ui.muted}>CVSU user</Text>
								)}
								<Text style={ui.muted}> · {new Date(bug.created_at).toLocaleString()}</Text>
							</View>
							<Text style={[ui.muted, { marginTop: 4 }]}>
								Area: {bugCategoryLabel[bug.category] || bug.category} · Version {bug.version}
							</Text>
							{!!envSummary && <Text style={[ui.muted, { marginTop: 4 }]}>Environment: {envSummary}</Text>}
							<Text selectable style={{ color: C.text, lineHeight: 22, marginTop: 12 }}>
								{bug.description}
							</Text>
						</View>

						<Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginTop: 6, marginBottom: 8 }]}>
							Update bug report
						</Text>
						<View style={[ui.card, { padding: 15 }]}>
							<ChoiceRow
								label="STATUS"
								value={status}
								onChange={(value) => {
									setStatus(value);
									setFormError("");
								}}
								options={BUG_STATUSES.map((value) => ({ value, label: bugStatusLabel[value] }))}
							/>
							<ChoiceRow
								label="SEVERITY"
								value={severity}
								onChange={(value) => {
									setSeverity(value);
									setFormError("");
								}}
								options={BUG_SEVERITIES.map((value) => ({ value, label: bugSeverityLabel[value] }))}
							/>
							<Text style={ui.label}>Note to reporter (optional)</Text>
							<TextInput
								multiline
								maxLength={1000}
								value={resolutionNote}
								onChangeText={(value) => {
									setResolutionNote(value);
									setFormError("");
								}}
								placeholder="Share fix details or next steps with the reporter."
								accessibilityLabel="Note to reporter"
								style={[ui.input, { minHeight: 90, textAlignVertical: "top" }]}
							/>
							{!!formError && (
								<Text style={[ui.error, { marginTop: 8 }]} accessibilityLiveRegion="polite">
									{formError}
								</Text>
							)}
							<TouchableOpacity
								accessibilityRole="button"
								disabled={saving}
								onPress={save}
								style={[ui.button, { marginTop: 12, opacity: saving ? 0.7 : 1 }]}>
								<Text style={ui.buttonText}>{saving ? "Saving..." : "Save changes"}</Text>
							</TouchableOpacity>
						</View>
					</>
				)}
			</KeyboardAwareScrollView>
		</KeyboardAvoidingView>
	);
}
