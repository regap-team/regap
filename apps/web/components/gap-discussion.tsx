"use client";

import { CheckCircle2, MessageSquare, TriangleAlert } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { Gap, GapComment } from "@/lib/research-models";
import { approvalState, newComment } from "@/lib/version-history";

const KIND_LABEL: Record<GapComment["kind"], string> = {
	comment: "commented",
	approve: "approved",
	"request-changes": "requested changes",
};

function when(value: string) {
	return new Intl.DateTimeFormat(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(new Date(value));
}

export function GapDiscussion({
	gap,
	displayName,
	onDisplayNameChange,
	onPost,
	synced,
}: {
	gap: Gap;
	displayName: string;
	onDisplayNameChange: (name: string) => void;
	onPost: (comment: GapComment) => void;
	/** True when this workspace is linked to a team, so teammates see the thread. */
	synced: boolean;
}) {
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const comments = gap.comments ?? [];
	const votes = approvalState(gap);

	function post(kind: GapComment["kind"], event?: FormEvent) {
		event?.preventDefault();
		if (!displayName.trim()) {
			setError("Add your name so teammates know who wrote this.");
			return;
		}
		if (kind === "comment" && !text.trim()) {
			setError("Write a comment first.");
			return;
		}
		if (kind === "request-changes" && !text.trim()) {
			setError("Say what should change before requesting changes.");
			return;
		}
		setError(null);
		onPost(newComment(displayName, kind, text));
		setText("");
	}

	return (
		<section
			className="gap-discussion"
			aria-labelledby={`discussion-${gap.id}`}
		>
			<div className="inspector-divider" />
			<h4 id={`discussion-${gap.id}`}>
				<MessageSquare size={15} /> Team discussion
			</h4>
			<div className="approval-summary">
				{votes.approvedBy.length > 0 && (
					<span className="approval-pill approval-pill--ok">
						<CheckCircle2 size={14} /> Approved by {votes.approvedBy.join(", ")}
					</span>
				)}
				{votes.changesRequestedBy.length > 0 && (
					<span className="approval-pill approval-pill--warn">
						<TriangleAlert size={14} /> Changes requested by{" "}
						{votes.changesRequestedBy.join(", ")}
					</span>
				)}
				{votes.approvedBy.length === 0 &&
					votes.changesRequestedBy.length === 0 && (
						<span className="approval-pill">
							No approvals for the current wording yet
						</span>
					)}
			</div>
			{comments.length > 0 && (
				<ol className="comment-list">
					{comments.map((comment) => (
						<li
							key={comment.id}
							className={`comment-item comment-item--${comment.kind}`}
						>
							<div className="comment-meta">
								<strong>{comment.author}</strong> {KIND_LABEL[comment.kind]} ·{" "}
								<time dateTime={comment.createdAt}>
									{when(comment.createdAt)}
								</time>
							</div>
							{comment.text && <p>{comment.text}</p>}
						</li>
					))}
				</ol>
			)}
			<form
				className="comment-form"
				onSubmit={(event) => post("comment", event)}
			>
				<label>
					<span>Your name</span>
					<input
						value={displayName}
						maxLength={80}
						onChange={(event) => onDisplayNameChange(event.target.value)}
						placeholder="e.g. Jandos"
						autoComplete="name"
					/>
				</label>
				<label>
					<span>Comment</span>
					<textarea
						value={text}
						maxLength={2000}
						rows={3}
						onChange={(event) => setText(event.target.value)}
						placeholder="Ask a question, suggest a source or explain your vote"
					/>
				</label>
				{error && (
					<p className="research-error" role="alert">
						{error}
					</p>
				)}
				<div className="comment-actions">
					<button type="submit" className="ghost-button">
						Comment
					</button>
					<button
						type="button"
						className="ghost-button comment-approve"
						onClick={() => post("approve")}
					>
						<CheckCircle2 size={15} /> Approve
					</button>
					<button
						type="button"
						className="ghost-button"
						onClick={() => post("request-changes")}
					>
						Request changes
					</button>
				</div>
				<p className="research-help">
					{synced
						? "Teammates see this thread after the next sync."
						: "Set up team sync from the sidebar so teammates can join this thread."}{" "}
					Approvals apply to the current wording: editing the gap clears them.
				</p>
			</form>
		</section>
	);
}
