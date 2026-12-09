import { useCallback, useRef, useState } from "react";
import { Platform, Text, TextInput, TouchableOpacity, View } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { useFocusEffect, useRouter } from "expo-router";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PageHeader } from "../../components/AccountUI";
import { C, ui } from "../../components/AppUI";
import { useToast } from "../../components/Toast";
import { BUG_CATEGORIES, BUG_SEVERITIES, bugCategoryLabel, bugSeverityLabel, bugStatusLabel } from "../../lib/admin";
import { errorMessage } from "../../lib/errors";
import { supabase } from "../../lib/supabase";

const STATUS_COLORS = {
	open: "#8b390d",
	in_progress: "#1e56a0",
	resolved: C.green,
	closed: C.muted,
};

export default function ReportBug() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const toast = useToast();
	const [category, setCategory] = useState("ui_layout");
	const [severity, setSeverity] = useState("normal");
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [formError, setFormError] = useState("");
	const [history, setHistory] = useState([]);
	const [loadingHistory, setLoadingHistory] = useState(true);
	const [historyError, setHistoryError] = useState("");
	const revision = useRef(0);

	const appVersion = Constants.expoConfig?.version || Constants.nativeAppVersion || "1.0.0";
	const deviceSummary = {
		brand: Device.brand || null,
		model: Device.modelName || null,
		os_name: Device.osName || Platform.OS,
		os_version: Device.osVersion || String(Platform.Version || ""),
	};

	const loadHistory = useCallback(async () => {
		const request = ++revision.current;
		setLoadingHistory(true);
		setHistoryError("");
		try {
			const { data, error: err } = await supabase.rpc("list_my_bug_reports", { p_offset: 0 });
			if (err) throw err;
			if (request === revision.current) setHistory(data || []);
		} catch (e) {
			if (request === revision.current) setHistoryError(errorMessage(e, "Could not load your bug reports."));
		} finally {
			if (request === revision.current) setLoadingHistory(false);
		}
	}, []);

	useFocusEffect(
		useCallback(() => {
			loadHistory();
			return () => {
				revision.current++;
			};
		}, [loadHistory]),
	);

	async function submit() {
		if (submitting) return;
		const cleanTitle = title.trim();
		const cleanDescription = description.trim();
		if (cleanTitle.length < 5) {
			setFormError("Enter a short summary of at least 5 characters.");
			return;
		}
		if (cleanDescription.length < 10) {
			setFormError("Describe what happened in at least 10 characters.");
			return;
		}
		setSubmitting(true);
		setFormError("");
		try {
			const { error: err } = await supabase.rpc("submit_bug_report", {
				p_category: category,
				p_severity: severity,
				p_title: cleanTitle,
				p_description: cleanDescription,
				p_app_version: appVersion,
				p_platform: Platform.OS,
				p_device_info: deviceSummary,
			});
			if (err) throw err;
			setTitle("");
			setDescription("");
			setSeverity("normal");
			toast("Bug report sent to administrators.");
			await loadHistory();
		} catch (e) {
			const message = errorMessage(e, "Could not submit your bug report. Please try again.");
			setFormError(message);
		} finally {
			setSubmitting(false);
		}
	}

	const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(dashboard)/profile"));

	return (
		<KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
			<KeyboardAwareScrollView
				keyboardShouldPersistTaps="handled"
				bottomOffset={16}
				contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 28), flexGrow: 1 }]}>
				<PageHeader title="Report a bug" onBack={goBack} />
				<Text style={[ui.muted, { lineHeight: 20, marginBottom: 14 }]}>
					Let administrators know about crashes, layout glitches, or broken features. Basic app and device details are attached automatically.
				</Text>

				<View style={[ui.card, { padding: 15 }]}>
					<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", marginBottom: 8 }]}>AREA</Text>
					<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
						{BUG_CATEGORIES.map((value) => {
							const selected = category === value;
							return (
								<TouchableOpacity
									key={value}
									accessibilityRole="button"
									accessibilityState={{ selected }}
									onPress={() => setCategory(value)}
									style={{
										minHeight: 38,
										paddingHorizontal: 12,
										borderRadius: 19,
										borderWidth: 1,
										borderColor: selected ? C.green : C.line,
										backgroundColor: selected ? C.green : C.card,
										justifyContent: "center",
									}}>
									<Text style={{ color: selected ? "white" : C.text, fontWeight: "700", fontSize: 13 }}>
										{bugCategoryLabel[value]}
									</Text>
								</TouchableOpacity>
							);
						})}
					</View>

					<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", marginBottom: 8 }]}>SEVERITY</Text>
					<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
						{BUG_SEVERITIES.map((value) => {
							const selected = severity === value;
							return (
								<TouchableOpacity
									key={value}
									accessibilityRole="button"
									accessibilityState={{ selected }}
									onPress={() => setSeverity(value)}
									style={{
										minHeight: 38,
										paddingHorizontal: 12,
										borderRadius: 19,
										borderWidth: 1,
										borderColor: selected ? C.green : C.line,
										backgroundColor: selected ? C.green : C.card,
										justifyContent: "center",
									}}>
									<Text style={{ color: selected ? "white" : C.text, fontWeight: "700", fontSize: 13 }}>
										{bugSeverityLabel[value]}
									</Text>
								</TouchableOpacity>
							);
						})}
					</View>

					<Text style={ui.label}>Summary</Text>
					<TextInput
						maxLength={120}
						value={title}
						onChangeText={(value) => {
							setTitle(value);
							setFormError("");
						}}
						placeholder="e.g., Photos fail to load on post details"
						accessibilityLabel="Bug summary"
						style={ui.input}
					/>

					<Text style={[ui.label, { marginTop: 12 }]}>What happened?</Text>
					<TextInput
						multiline
						maxLength={2000}
						value={description}
						onChangeText={(value) => {
							setDescription(value);
							setFormError("");
						}}
						placeholder="Describe what you were doing, what happened, and how to reproduce it."
						accessibilityLabel="Bug description"
						style={[ui.input, { minHeight: 110, textAlignVertical: "top" }]}
					/>

					<Text style={[ui.muted, { fontSize: 12, marginTop: 10 }]}>
						Attached context: {deviceSummary.os_name} {deviceSummary.os_version} · v{appVersion}
						{deviceSummary.model ? ` · ${deviceSummary.model}` : ""}
					</Text>

					{!!formError && (
						<Text style={[ui.error, { marginTop: 10 }]} accessibilityLiveRegion="polite">
							{formError}
						</Text>
					)}

					<TouchableOpacity
						accessibilityRole="button"
						disabled={submitting}
						onPress={submit}
						style={[ui.button, { marginTop: 14, opacity: submitting ? 0.7 : 1 }]}>
						<Text style={ui.buttonText}>{submitting ? "Sending..." : "Submit bug report"}</Text>
					</TouchableOpacity>
				</View>

				<Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginTop: 18, marginBottom: 8 }]}>
					Your recent bug reports
				</Text>
				{!!historyError && <Text style={ui.error}>{historyError}</Text>}
				{loadingHistory && history.length === 0 ? (
					<Text style={ui.muted}>Loading your bug reports…</Text>
				) : history.length === 0 ? (
					<View style={[ui.card, { padding: 15 }]}>
						<Text style={ui.muted}>You have not submitted any bug reports yet.</Text>
					</View>
				) : (
					history.map((item) => (
						<View key={item.id} style={[ui.card, { padding: 15 }]}>
							<View style={[ui.row, { justifyContent: "space-between", gap: 10, alignItems: "flex-start" }]}>
								<Text style={[ui.heading, { fontSize: 16, flex: 1 }]}>{item.title}</Text>
								<Text style={{ color: STATUS_COLORS[item.status] || C.green, fontWeight: "700", fontSize: 12 }}>
									{bugStatusLabel[item.status] || item.status}
								</Text>
							</View>
							<Text style={[ui.muted, { marginTop: 4, fontSize: 13 }]}>
								{bugCategoryLabel[item.category] || item.category} · {bugSeverityLabel[item.severity] || item.severity} ·{" "}
								{new Date(item.created_at).toLocaleDateString()}
							</Text>
							<Text style={{ color: C.text, lineHeight: 20, marginTop: 8 }}>{item.description}</Text>
							{!!item.resolution_note && (
								<View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 12, paddingTop: 10 }}>
									<Text style={{ color: C.green, fontWeight: "700", fontSize: 12 }}>ADMINISTRATOR NOTE</Text>
									<Text style={{ color: C.text, lineHeight: 20, marginTop: 4 }}>{item.resolution_note}</Text>
								</View>
							)}
						</View>
					))
				)}
			</KeyboardAwareScrollView>
		</KeyboardAvoidingView>
	);
}
