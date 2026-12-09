import { reportCategoryLabel } from "../../../../lib/reportCategories";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { PageHeader } from "../../../../components/AccountUI";
import { CasePriorityBadge, CaseSourceBadge, CaseStatusBadge } from "../../../../components/admin/AdminBadges";
import AdminActionSheet from "../../../../components/admin/AdminActionSheet";
import FilterDateField from "../../../../components/FilterDateField";
import { C, ui } from "../../../../components/AppUI";
import { RequestDetailSkeleton } from "../../../../components/MotionUI";
import { useToast } from "../../../../components/Toast";
import { useIsAdmin } from "../../../../hooks/useIsAdmin";
import {
	auditActionLabel,
	CASE_OUTCOMES,
	CASE_PRIORITIES,
	CASE_STATUSES,
	caseOutcomeLabel,
	casePriorityLabel,
	caseSourceLabel,
	caseStatusLabel,
	caseSubject,
	isCaseContentHidden,
	personName,
	RESTRICTION_KINDS,
	restrictionEndIso,
	restrictionKindLabel,
} from "../../../../lib/admin";
import { errorMessage } from "../../../../lib/errors";
import { supabase } from "../../../../lib/supabase";

function Section({ title, subtitle, children }) {
	return (
		<View style={{ marginBottom: 16 }}>
			<Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 8 }]}>
				{title}
			</Text>
			{!!subtitle && <Text style={[ui.muted, { lineHeight: 20, marginBottom: 10 }]}>{subtitle}</Text>}
			<View style={[ui.card, { padding: 15, marginBottom: 0 }]}>{children}</View>
		</View>
	);
}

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

function Fact({ label, value }) {
	return (
		<View style={{ marginTop: 8 }}>
			<Text style={[ui.muted, { fontSize: 12 }]}>{label}</Text>
			<Text selectable style={{ color: C.text, fontSize: 15, fontWeight: "600", marginTop: 2 }}>
				{value || "Not available"}
			</Text>
		</View>
	);
}

const sourceContentLabel = { message: "Reported message", initial_response: "Initial response", response: "Response" };

export default function AdminCase() {
	const { id } = useLocalSearchParams();
	const router = useRouter();
	const toast = useToast();
	const { isAdmin, loading: adminLoading, error: adminError } = useIsAdmin();
	const [payload, setPayload] = useState(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [caseStatus, setCaseStatus] = useState("submitted");
	const [casePriority, setCasePriority] = useState("normal");
	const [caseOutcome, setCaseOutcome] = useState("");
	const [caseReason, setCaseReason] = useState("");
	const [formError, setFormError] = useState("");
	const [savingCase, setSavingCase] = useState(false);
	const [contacts, setContacts] = useState(null);
	const [contactError, setContactError] = useState("");
	const [sheet, setSheet] = useState("");
	const [sheetError, setSheetError] = useState("");
	const [actionBusy, setActionBusy] = useState(false);
	const [restrictionKind, setRestrictionKind] = useState("warning");
	const [restrictionEnd, setRestrictionEnd] = useState({ date: "", time: "" });
	const [restrictionTarget, setRestrictionTarget] = useState(null);
	const [showAllRestrictions, setShowAllRestrictions] = useState(false);
	const revision = useRef(0);

	const load = useCallback(async () => {
		if (!isAdmin || typeof id !== "string") return;
		const request = ++revision.current;
		setLoading(true);
		setError("");
		try {
			const { data, error: err } = await supabase.rpc("admin_get_case", { p_case_id: id });
			if (err) throw err;
			if (request !== revision.current) return;
			setPayload(data);
			setCaseStatus(data.case.status);
			setCasePriority(data.case.priority);
			setCaseOutcome(data.case.outcome || "");
			setCaseReason("");
			setFormError("");
			setContacts(null);
			setContactError("");
			setShowAllRestrictions(false);
			try {
				const { data: contactData, error: contactErr } = await supabase.rpc("admin_get_case_contact", { p_case_id: data.case.id });
				if (contactErr) throw contactErr;
				if (request === revision.current) setContacts(Array.isArray(contactData) ? contactData[0] : contactData);
			} catch (contactFailure) {
				if (request === revision.current) setContactError(errorMessage(contactFailure, "Could not load contact details."));
			}
		} catch (e) {
			if (request === revision.current) setError(errorMessage(e, "Could not load this case. Please try again."));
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

	const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(dashboard)/admin"));
	const caseRow = payload?.case;
	const source = payload?.source;
	const subject = caseSubject(source, payload?.claim);
	const hidden = isCaseContentHidden(source);
	const canHide = !!source && (source.kind === "post_report" || source.kind === "chat_report");
	const activeRestrictions = (payload?.restrictions || []).filter(
		(item) => !item.revoked_at && (!item.ends_at || new Date(item.ends_at) > new Date()),
	);
	const inactiveRestrictions = (payload?.restrictions || []).filter(
		(item) => item.revoked_at || (item.ends_at && new Date(item.ends_at) <= new Date()),
	);
	const visibleInactiveRestrictions = showAllRestrictions ? inactiveRestrictions : inactiveRestrictions.slice(0, 3);

	function openSheet(type, target = null) {
		setSheet(type);
		setSheetError("");
		setRestrictionTarget(target);
		if (type === "restrict") {
			setRestrictionKind("warning");
			setRestrictionEnd({ date: "", time: "" });
		}
	}

	function renderRestriction(item) {
		const active = !item.revoked_at && (!item.ends_at || new Date(item.ends_at) > new Date());
		return (
			<View key={item.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
				<View style={[ui.row, { justifyContent: "space-between", gap: 8 }]}>
					<Text style={{ color: C.text, fontWeight: "700" }}>{restrictionKindLabel[item.kind] || item.kind}</Text>
					<Text style={[ui.muted, { fontSize: 12 }]}>{item.revoked_at ? "Lifted" : active ? "Active" : "Expired"}</Text>
				</View>
				<Text style={[ui.muted, { lineHeight: 20, marginTop: 4 }]}>{item.reason}</Text>
				<Text style={[ui.muted, { fontSize: 12, marginTop: 4 }]}>
					{new Date(item.created_at).toLocaleString()}
					{item.ends_at ? ` · Ends ${new Date(item.ends_at).toLocaleString()}` : ""}
				</Text>
				{active && (
					<TouchableOpacity
						accessibilityRole="button"
						onPress={() => openSheet("lift", item)}
						style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
						<Text style={{ color: C.green, fontWeight: "700" }}>Lift restriction</Text>
					</TouchableOpacity>
				)}
			</View>
		);
	}

	async function saveCase() {
		if (!caseRow || savingCase) return;
		if (caseStatus === "resolved" && !caseOutcome) {
			setFormError("Choose an outcome before resolving this case.");
			return;
		}
		setSavingCase(true);
		setFormError("");
		try {
			const { data, error: err } = await supabase.rpc("admin_update_case", {
				p_case_id: caseRow.id,
				p_expected_version: caseRow.version,
				p_status: caseStatus,
				p_outcome: caseStatus === "resolved" ? caseOutcome : null,
				p_priority: casePriority,
				p_reason: caseReason.trim() || null,
			});
			if (err) throw err;
			setPayload(data);
			setCaseStatus(data.case.status);
			setCasePriority(data.case.priority);
			setCaseOutcome(data.case.outcome || "");
			setCaseReason("");
			toast("Case updated.");
		} catch (e) {
			const message = errorMessage(e, "Could not update this case. Please try again.");
			setFormError(message);
			toast(message, "error");
			if (e?.message === "CASE_CONFLICT") await load();
		} finally {
			setSavingCase(false);
		}
	}

	async function submitSheet(text, valid) {
		if (actionBusy || !caseRow) return;
		const minimum = ["note", "reply"].includes(sheet) ? 1 : 5;
		if (!valid || text.length < minimum) {
			setSheetError(minimum === 1 ? "Enter at least 1 character." : "Enter at least 5 characters.");
			return;
		}
		setActionBusy(true);
		setSheetError("");
		try {
			let result;
			if (sheet === "note") result = await supabase.rpc("admin_add_note", { p_case_id: caseRow.id, p_body: text });
			else if (sheet === "reply") result = await supabase.rpc("admin_reply_reporter", { p_case_id: caseRow.id, p_body: text });
			else if (sheet === "hide") result = await supabase.rpc("admin_hide_content", { p_case_id: caseRow.id, p_reason: text });
			else if (sheet === "restore") result = await supabase.rpc("admin_restore_content", { p_case_id: caseRow.id, p_reason: text });
			else if (sheet === "restrict")
				result = await supabase.rpc("admin_restrict_account", {
					p_user_id: caseRow.reported_user_id,
					p_kind: restrictionKind,
					p_reason: text,
					p_ends_at: restrictionKind === "limited" ? restrictionEndIso(restrictionEnd) : null,
				});
			else if (sheet === "lift")
				result = await supabase.rpc("admin_lift_restriction", { p_restriction_id: restrictionTarget?.id, p_reason: text });
			if (result?.error) throw result.error;
			const messages = {
				note: "Internal note added.",
				reply: "Reply sent to the reporter.",
				hide: "Content hidden.",
				restore: "Content restored.",
				restrict: "Account restricted.",
				lift: "Restriction lifted.",
			};
			setSheet("");
			setRestrictionEnd({ date: "", time: "" });
			toast(messages[sheet] || "Saved.");
			await load();
		} catch (e) {
			setSheetError(errorMessage(e, "Could not complete this action. Please try again."));
		} finally {
			setActionBusy(false);
		}
	}

	const denied = !adminLoading && !isAdmin;
	const title = loading && !payload ? "Case details" : subject;

	const sheetProps = {
		note: {
			title: "Add internal note",
			label: "Internal note",
			placeholder: "What should other administrators know?",
			submitLabel: "Add note",
			minLength: 1,
			hint: "Internal notes are never shown to the reporter.",
		},
		reply: {
			title: "Reply to reporter",
			label: "Reply",
			placeholder: "Explain the outcome or ask for more information.",
			submitLabel: "Send reply",
			minLength: 1,
			hint: "The reporter sees this reply in My reports and receives a notification.",
		},
		hide: {
			title: "Hide reported content",
			label: "Reason for hiding",
			placeholder: "Why should this content be hidden?",
			submitLabel: "Hide content",
			hint: "The content leaves normal views. The original is kept as moderation evidence.",
		},
		restore: {
			title: "Restore reported content",
			label: "Reason for restoring",
			placeholder: "Why can this content be shown again?",
			submitLabel: "Restore content",
			hint: "The content returns to normal views.",
		},
		restrict: {
			title: "Restrict reported account",
			label: "Reason for restriction",
			placeholder: "What did this account do?",
			submitLabel: "Apply restriction",
			hint: "Warnings notify the account but do not limit it. Limited accounts cannot create requests, messages or reports. Suspended accounts cannot use the app. Leave the end date blank for no automatic expiry.",
		},
		lift: {
			title: "Lift restriction",
			label: "Reason for lifting",
			placeholder: "Why can this restriction be lifted?",
			submitLabel: "Lift restriction",
		},
	};

	return (
		<KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
			<KeyboardAwareScrollView
				keyboardShouldPersistTaps="handled"
				bottomOffset={16}
				contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: 32, flexGrow: 1 }]}>
				<PageHeader title={title} onBack={goBack} />
				{adminError && <Text style={ui.error}>{adminError}</Text>}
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
				{payload && (
					<>
						<View style={[ui.row, { gap: 8, flexWrap: "wrap", marginBottom: 14 }]}>
							<CaseStatusBadge status={caseRow.status} />
							<CasePriorityBadge priority={caseRow.priority} status={caseRow.status} />
							<CaseSourceBadge source={caseRow.source_kind} />
						</View>
						<View style={[ui.card, { padding: 15 }]}>
							<Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>{subject}</Text>
							<Text style={[ui.muted, { marginTop: 6, lineHeight: 20 }]}>
								Reported by {personName(payload.reporter, "Unknown reporter")} · {new Date(caseRow.created_at).toLocaleString()}
							</Text>
							{!!payload.reported_user && (
								<Text style={[ui.muted, { marginTop: 4, lineHeight: 20 }]}>
									Reported account: {personName(payload.reported_user)}
								</Text>
							)}
							<Text style={[ui.muted, { marginTop: 4, lineHeight: 20 }]}>
								Version {caseRow.version}
								{caseRow.resolved_at ? ` · Resolved ${new Date(caseRow.resolved_at).toLocaleDateString()}` : ""}
							</Text>
							{!!payload.claim && (
								<Text style={[ui.muted, { marginTop: 4, lineHeight: 20, textTransform: "capitalize" }]}>
									Request: {payload.claim.status}
									{payload.claim.post_type ? ` · ${payload.claim.post_type === "found" ? "Found" : "Lost"} item` : ""}
								</Text>
							)}
						</View>

						<Section title="Reported content">
							{!!source && (
								<View
									style={{
										padding: 10,
										borderRadius: 6,
										backgroundColor: "#fdf8ef",
										borderLeftWidth: 3,
										borderLeftColor: "#b06b24",
										marginBottom: 12,
									}}>
									<Text style={{ color: "#8b390d", fontSize: 11, fontWeight: "700", letterSpacing: 0.4 }}>REPORT REASON</Text>
									<Text selectable style={{ color: C.text, fontSize: 15, lineHeight: 21, marginTop: 4 }}>
										{source.reason || "Not provided"}
									</Text>
								</View>
							)}
							{!!source?.category && (
								<Text style={[ui.muted, { marginBottom: 8 }]}>Category: {reportCategoryLabel(source.category)}</Text>
							)}
							{source?.kind === "post_report" &&
								(source.post ? (
									<>
										<Text style={{ color: C.text, fontWeight: "700", fontSize: 16 }}>{source.post.item}</Text>
										<Text style={[ui.muted, { marginTop: 4, textTransform: "capitalize" }]}>
											{source.post.type} · {source.post.status}
										</Text>
										<Text style={{ color: C.text, lineHeight: 21, marginTop: 10 }}>
											{source.post.description || "No description."}
										</Text>
										<Text style={[ui.muted, { marginTop: 10, fontSize: 12 }]}>
											{source.post.hidden_at ? "Hidden from normal views." : "Visible in normal views."}
										</Text>
									</>
								) : (
									<Text style={ui.muted}>The reported post is no longer available.</Text>
								))}
							{source?.kind === "chat_report" && (
								<>
									{source.content_kind === "message" ? (
										<>
											<Text style={[ui.muted, { fontSize: 12, fontWeight: "700" }]}>
												{(sourceContentLabel[source.content_kind] || "Reported content").toUpperCase()}
											</Text>
											<Text selectable style={{ color: C.text, lineHeight: 21, marginTop: 8 }}>
												{source.content_snapshot || "The reported message is no longer available."}
											</Text>
											<Text style={[ui.muted, { marginTop: 10, fontSize: 12 }]}>
												{source.content_hidden_at ? "Hidden from normal views." : "Visible in normal views."}
											</Text>
										</>
									) : (
										<>
											<Text style={[ui.muted, { fontSize: 12, fontWeight: "700" }]}>PRIVATE REQUEST TEXT</Text>
											<Text style={[ui.muted, { lineHeight: 21, marginTop: 8 }]}>
												Only the reported message is shown to administrators. Other conversation text stays private.
											</Text>
											<Text style={[ui.muted, { marginTop: 10, fontSize: 12 }]}>
												{source.content_hidden_at
													? "Reported response hidden from normal views."
													: "Reported response visible to participants."}
											</Text>
										</>
									)}
								</>
							)}
							{source?.kind === "handover_appeal" && <Text style={{ color: C.text, lineHeight: 21 }}>{source.explanation}</Text>}
							{canHide && (
								<View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
									{!hidden && (
										<TouchableOpacity
											accessibilityRole="button"
											onPress={() => openSheet("hide")}
											style={[ui.button, { flex: 1, backgroundColor: "#a63429" }]}>
											<Text style={ui.buttonText}>Hide content</Text>
										</TouchableOpacity>
									)}
									{hidden && (
										<TouchableOpacity
											accessibilityRole="button"
											onPress={() => openSheet("restore")}
											style={[ui.button, { flex: 1 }]}>
											<Text style={ui.buttonText}>Restore content</Text>
										</TouchableOpacity>
									)}
								</View>
							)}
						</Section>

						<Section title="Update case" subtitle="Status, priority and outcome changes are recorded in the audit log.">
							<ChoiceRow
								label="STATUS"
								value={caseStatus}
								onChange={(value) => {
									setCaseStatus(value);
									setFormError("");
								}}
								options={CASE_STATUSES.map((value) => ({ value, label: caseStatusLabel[value] }))}
							/>
							<ChoiceRow
								label="PRIORITY"
								value={casePriority}
								onChange={(value) => {
									setCasePriority(value);
									setFormError("");
								}}
								options={CASE_PRIORITIES.map((value) => ({ value, label: casePriorityLabel[value] }))}
							/>
							{caseStatus === "resolved" && (
								<ChoiceRow
									label="OUTCOME"
									value={caseOutcome}
									onChange={(value) => {
										setCaseOutcome(value);
										setFormError("");
									}}
									options={CASE_OUTCOMES.map((value) => ({ value, label: caseOutcomeLabel[value] }))}
								/>
							)}
							<Text style={ui.label}>Internal rationale (optional)</Text>
							<TextInput
								multiline
								maxLength={1000}
								value={caseReason}
								onChangeText={(value) => {
									setCaseReason(value);
									setFormError("");
								}}
								placeholder="Why is the case changing?"
								accessibilityLabel="Internal rationale"
								style={[ui.input, { minHeight: 90, textAlignVertical: "top" }]}
							/>
							{!!formError && (
								<Text style={[ui.error, { marginTop: 8 }]} accessibilityLiveRegion="polite">
									{formError}
								</Text>
							)}
							<TouchableOpacity
								accessibilityRole="button"
								disabled={savingCase}
								onPress={saveCase}
								style={[ui.button, { marginTop: 12, opacity: savingCase ? 0.7 : 1 }]}>
								<Text style={ui.buttonText}>{savingCase ? "Saving..." : "Save case changes"}</Text>
							</TouchableOpacity>
						</Section>

						<Section title="Contact details" subtitle="Contact details are shown automatically and recorded in the audit log.">
							{!!contactError && <Text style={[ui.error, { marginBottom: 8 }]}>{contactError}</Text>}
							{contacts ? (
								<>
									<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", letterSpacing: 0.4 }]}>REPORTER</Text>
									<Fact label="Contact number" value={contacts.reporter_contact} />
									<Fact label="Messenger" value={contacts.reporter_messenger} />
									<View style={{ borderTopWidth: 1, borderTopColor: C.line, marginVertical: 12 }} />
									<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", letterSpacing: 0.4 }]}>REPORTED ACCOUNT</Text>
									<Fact label="Contact number" value={contacts.reported_contact} />
									<Fact label="Messenger" value={contacts.reported_messenger} />
								</>
							) : (
								!contactError && <Text style={[ui.muted, { lineHeight: 20 }]}>Loading contact details…</Text>
							)}
						</Section>

						<Section title="Restrictions" subtitle="Restrictions apply to the reported account.">
							{payload.reported_user ? (
								<>
									{activeRestrictions.length === 0 && <Text style={[ui.muted, { lineHeight: 20 }]}>No active restrictions.</Text>}
									{activeRestrictions.map(renderRestriction)}
									{visibleInactiveRestrictions.length > 0 && (
										<Text style={[ui.muted, { fontSize: 12, fontWeight: "700", marginTop: 14 }]}>RESTRICTION HISTORY</Text>
									)}
									{visibleInactiveRestrictions.map(renderRestriction)}
									{inactiveRestrictions.length > 3 && (
										<TouchableOpacity
											accessibilityRole="button"
											accessibilityState={{ expanded: showAllRestrictions }}
											onPress={() => setShowAllRestrictions((value) => !value)}
											style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start", marginTop: 4 }}>
											<Text style={{ color: C.green, fontWeight: "700" }}>
												{showAllRestrictions
													? "Show fewer restrictions"
													: `Show all ${inactiveRestrictions.length} past restrictions`}
											</Text>
										</TouchableOpacity>
									)}
									<TouchableOpacity
										accessibilityRole="button"
										onPress={() => openSheet("restrict")}
										style={[ui.outline, { marginTop: 12 }]}>
										<Text style={{ color: C.green, fontWeight: "700" }}>Restrict account</Text>
									</TouchableOpacity>
								</>
							) : (
								<Text style={ui.muted}>The reported account is no longer available.</Text>
							)}
						</Section>

						<Section title="Notes and replies" subtitle="Internal notes stay administrator-only. Replies are visible to the reporter.">
							{(payload.comments || []).length === 0 && <Text style={ui.muted}>No notes or replies yet.</Text>}
							{(payload.comments || []).map((comment) => (
								<View key={comment.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
									<View style={[ui.row, { gap: 8, flexWrap: "wrap" }]}>
										<Text style={{ color: C.text, fontWeight: "700", flexShrink: 1 }}>{comment.author_name}</Text>
										<Text
											style={{ color: comment.visibility === "reporter" ? C.green : C.muted, fontSize: 12, fontWeight: "700" }}>
											{comment.visibility === "reporter" ? "REPLY TO REPORTER" : "INTERNAL NOTE"}
										</Text>
									</View>
									<Text style={{ color: C.text, lineHeight: 21, marginTop: 5 }}>{comment.body}</Text>
									<Text style={[ui.muted, { fontSize: 12, marginTop: 4 }]}>{new Date(comment.created_at).toLocaleString()}</Text>
								</View>
							))}
							<View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
								<TouchableOpacity accessibilityRole="button" onPress={() => openSheet("note")} style={[ui.outline, { flex: 1 }]}>
									<Text style={{ color: C.green, fontWeight: "700" }}>Add note</Text>
								</TouchableOpacity>
								<TouchableOpacity accessibilityRole="button" onPress={() => openSheet("reply")} style={[ui.button, { flex: 1 }]}>
									<Text style={ui.buttonText}>Reply to reporter</Text>
								</TouchableOpacity>
							</View>
						</Section>

						{(payload.related || []).length > 0 && (
							<Section title="Related cases">
								{payload.related.map((item) => (
									<TouchableOpacity
										key={item.id}
										accessibilityRole="button"
										onPress={() => router.push({ pathname: "/(dashboard)/admin/case/[id]", params: { id: item.id } })}
										style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
										<View style={[ui.row, { justifyContent: "space-between", gap: 8 }]}>
											<Text style={{ color: C.text, fontWeight: "700", flex: 1 }}>
												{caseSourceLabel[item.source_kind] || "Case"}
											</Text>
											<Text style={{ color: C.green, fontSize: 12, fontWeight: "700" }}>
												{caseStatusLabel[item.status] || item.status}
											</Text>
										</View>
										{!!item.reason && (
											<Text style={[ui.muted, { lineHeight: 20, marginTop: 4 }]} numberOfLines={2}>
												{item.reason}
											</Text>
										)}
									</TouchableOpacity>
								))}
							</Section>
						)}

						<Section title="Audit log" subtitle="The latest administrative actions on this case.">
							{(payload.audit || []).length === 0 && <Text style={ui.muted}>No administrative actions yet.</Text>}
							{(payload.audit || [])
								.slice(-20)
								.reverse()
								.map((entry, index) => (
									<View
										key={`${entry.created_at}-${index}`}
										style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, marginTop: 9 }}>
										<Text style={{ color: C.text, fontWeight: "600" }}>{auditActionLabel[entry.action] || entry.action}</Text>
										<Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>
											{entry.actor_name} · {new Date(entry.created_at).toLocaleString()}
										</Text>
									</View>
								))}
							<TouchableOpacity
								accessibilityRole="button"
								onPress={() => router.push({ pathname: "/(dashboard)/admin/audit", params: { case: caseRow?.id || id } })}
								style={[ui.outline, { marginTop: 12 }]}>
								<Text style={{ color: C.green, fontWeight: "700" }}>View full audit log</Text>
							</TouchableOpacity>
						</Section>
					</>
				)}
			</KeyboardAwareScrollView>

			{!!sheet && sheetProps[sheet] && (
				<AdminActionSheet
					visible
					onClose={() => {
						if (!actionBusy) {
							setSheet("");
							setRestrictionEnd({ date: "", time: "" });
						}
					}}
					title={sheetProps[sheet].title}
					label={sheetProps[sheet].label}
					placeholder={sheetProps[sheet].placeholder}
					submitLabel={sheetProps[sheet].submitLabel}
					minLength={sheetProps[sheet].minLength || 5}
					hint={sheetProps[sheet].hint}
					busy={actionBusy}
					error={sheetError}
					onSubmit={submitSheet}>
					{sheet === "restrict" && (
						<>
							<ChoiceRow
								label="RESTRICTION TYPE"
								value={restrictionKind}
								onChange={setRestrictionKind}
								options={RESTRICTION_KINDS.map((value) => ({ value, label: restrictionKindLabel[value] }))}
							/>
							{restrictionKind === "limited" && (
								<FilterDateField
									label="End date (optional)"
									date={restrictionEnd.date}
									time={restrictionEnd.time}
									onChange={setRestrictionEnd}
								/>
							)}
						</>
					)}
				</AdminActionSheet>
			)}
		</KeyboardAvoidingView>
	);
}
