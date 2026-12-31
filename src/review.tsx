import { resolve } from "./anchors";
import { Changes } from "./changes";
import { useEffect, useState } from "react";
import { Check, Sparkles, Trash2, X } from "lucide-react";
import type { Editor } from "@tiptap/react";
import { names, api, type Detail, type Note } from "./client";
import { Avatar } from "./common";

type Props = {
  target?: { id: number };
  uid: number;
  mode: string;
  quote: string;
  span: string;
  detail?: Detail;
  reload: () => Promise<void>;
  editor: Editor;
  read: boolean;
  path: string;
  close: () => void;
  launch: (s: string) => void;
  warn: (s: string) => void;
};
export function Review({
  target,
  uid,
  mode,
  quote,
  span,
  detail,
  reload,
  editor,
  read,
  path,
  close,
  launch,
}: Props) {
  const [progress, showProgress] = useState("");
  const [body, write] = useState(""),
    [reply, respond] = useState(0),
    [answer, setAnswer] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const [action, choose] = useState("Improve writing"),
    [preview, setPreview] = useState(""),
    [model, setModel] = useState("");
  const ai = mode === "AI assistant",
    suggest = mode === "Suggestions",
    notes = detail?.notes || [];
  const [operation, selectOp] = useState("replace");
  const [base, setBase] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, edit] = useState<{
    id: number;
    previous: string;
    value: string;
  }>();
  useEffect(() => {
    if (!suggest || !target) return;
    setFilter("all");
    const frame = requestAnimationFrame(() => {
      const card = document.getElementById("review-" + target.id);
      card?.scrollIntoView({ block: "nearest" });
      card?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [suggest, target]);
  useEffect(() => {
    if (
      editing &&
      !notes.some((n) => n.id === editing.id && n.status !== "removed")
    ) {
      edit(undefined);
      warn("The message was removed while you were editing.");
    }
  }, [detail, editing]);
  function commentContent(n: Note) {
    if (n.status === "removed") return <small>Comment deleted</small>;
    const url = path + "/comments/" + n.id;
    const mine = n.uid === uid;
    if (!read && editing?.id === n.id)
      return (
        <>
          <textarea
            autoFocus
            aria-label="Edit message"
            value={editing.value}
            maxLength={4000}
            onChange={(e) => edit({ ...editing, value: e.target.value })}
          />
          <div className="actions">
            <button
              className="primary"
              disabled={busy || !editing.value.trim()}
              onClick={() =>
                run(async () => {
                  await api(url, "PATCH", {
                    text: editing.value,
                    previous: editing.previous,
                  });
                  edit(undefined);
                  await reload();
                })
              }
            >
              Save changes
            </button>
            <button disabled={busy} onClick={() => edit(undefined)}>
              Cancel
            </button>
          </div>
        </>
      );
    return (
      <>
        <div>{n.text}</div>
        {!read && (mine || detail?.role === "Owner") && (
          <div className="comment-tools">
            {mine && (
              <button
                disabled={busy || !!editing}
                onClick={() =>
                  edit({ id: n.id, previous: n.text, value: n.text })
                }
              >
                Edit {n.kind}
              </button>
            )}
            <button
              disabled={busy || !!editing}
              onClick={() => {
                const question =
                  n.kind === "reply"
                    ? "Delete this reply for everyone?"
                    : "Delete this comment for everyone? Existing replies will be kept.";
                if (window.confirm(question))
                  run(async () => {
                    await api(url, "DELETE");
                    if (reply === n.id) {
                      respond(0);
                      setAnswer("");
                    }
                    await reload();
                  });
              }}
            >
              Delete {n.kind}
            </button>
          </div>
        )}
      </>
    );
  }
  const ask = action === "Ask document";
  const [history, remember] = useState<{ question: string; answer: string }[]>(
    [],
  );
  const full = [
    "Ask document",
    "Summarize document",
    "Generate outline",
    "Extract action items",
    "Continue writing",
  ].includes(action);
  const run = async (fn: () => Promise<void>) => {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  };
  function post(kind: string, text: string, parent?: number) {
    return run(async () => {
      if (ai) {
        const current = resolve(editor, span);
        if (
          !current ||
          quote !== base ||
          editor.state.doc
            .textBetween(current.from, current.to, "\n")
            .trim() !== base
        )
          throw Error("Source changed. Generate a new preview.");
      }
      await api(path + "/notes", "POST", {
        kind,
        text,
        quote: parent ? "" : quote,
        parent,
        span: parent ? "" : span,
        source: ai ? "ai" : "human",
        operation: kind === "suggestion" ? operation : "replace",
      });
      await reload();
      write("");
      respond(0);
      setAnswer("");
      setFilter("all");
      if (ai) launch("Suggestions");
    });
  }
  function removeSuggestion(id: number) {
    if (
      !window.confirm(
        "Delete this suggestion for everyone? The document text will stay unchanged. This cannot be undone.",
      )
    )
      return;
    run(async () => {
      await api(path + "/suggestions/" + id, "DELETE");
      await reload();
    });
  }
  function decide(id: number, action: string) {
    run(async () => {
      await api(path + "/decision/" + id + "/" + action, "POST");
      await reload();
    });
  }
  function generate() {
    run(async () => {
      const source = full ? editor.getText() : quote;
      if (!source.trim() || source.length > 3000)
        throw Error("Provide 1–3,000 characters for this task.");
      const context = ask && base === source ? history : [];
      if (ask && !body.trim()) throw Error("Enter a question.");
      if (ask && base !== source) remember([]);

      let result = await api(path + "/assist", "POST", {
        text: source,
        action,
        instruction: action === "Custom" || ask ? body : "",
        history: context
          .slice(-2)
          .map((turn) => ({ ...turn, answer: turn.answer.slice(0, 800) })),
      });
      if (ask) {
        remember([...context, { question: body, answer: result.proposal }]);
        write("");
      }
      if (result.browserMessages) {
        const { infer } = await import("./browserModel");
        result = await infer(result.browserMessages, showProgress);
      }
      setBase(source);
      setPreview(result.proposal);
      setModel(result.model);
    });
  }
  function apply() {
    if (full) {
      if (editor.getText() !== base)
        return warn("Source changed. Generate a new preview.");
      editor
        .chain()
        .focus("end")
        .insertContentAt(
          editor.state.doc.content.size,
          preview.split(/\r?\n/).map((text) => ({
            type: "paragraph",
            content: text ? [{ type: "text", text }] : [],
          })),
        )
        .run();
    } else {
      const range = resolve(editor, span);
      if (
        !range ||
        editor.state.doc.textBetween(range.from, range.to, "\n").trim() !==
          base ||
        base.includes("\n")
      )
        return warn("Source changed. Select one passage again.");
      const offset = editor.state.doc
        .textBetween(range.from, range.to)
        .indexOf(base);
      editor.view.dispatch(
        editor.state.tr.insertText(
          preview,
          range.from + offset,
          range.from + offset + base.length,
        ),
      );
    }
    close();
  }
  function locate(saved: string) {
    const range = resolve(editor, saved);
    if (!range) return warn("The original selection has been removed.");
    if (matchMedia("(max-width:799px)").matches) close();
    editor.chain().focus().setTextSelection(range).scrollIntoView().run();
  }
  const allRows = notes
    .filter((n) => n.kind === (suggest ? "suggestion" : "comment"))
    .reverse();
  const rows = allRows.filter((n) => filter === "all" || n.status === filter);
  return (
    <section className="review">
      <h2>
        {mode}
        <button aria-label="Close panel" onClick={close}>
          <X />
        </button>
      </h2>
      {!read && (
        <>
          {ai && full ? (
            <p>Whole document · {editor.getText().length} / 3,000 characters</p>
          ) : quote ? (
            <blockquote>{quote}</blockquote>
          ) : (
            <p>
              {ai || suggest
                ? "Select a unique passage within one paragraph."
                : "Comment on this document or select a passage."}
            </p>
          )}
          {!(ai && full) && (
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                launch(mode);
                setModel("");
                setPreview("");
                warn("");
              }}
            >
              Use current selection
            </button>
          )}
          {ai && (
            <select
              aria-label="Writing task"
              value={action}
              disabled={busy}
              onChange={(e) => {
                choose(e.target.value);
                write("");
                remember([]);
                setModel("");
                setPreview("");
              }}
            >
              {[
                "Ask document",
                "Improve writing",
                "Make concise",
                "Fix grammar",
                "Change tone",
                "Summarize document",
                "Extract action items",
                "Generate outline",
                "Continue writing",
                "Translate to English",
                "Custom",
              ].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          )}
          {suggest && (
            <select
              aria-label="Suggestion type"
              value={operation}
              onChange={(e) => selectOp(e.target.value)}
            >
              <option value="replace">Replace selection</option>
              <option value="after">Insert after selection</option>
              <option value="delete">Delete selection</option>
            </select>
          )}
          {ask && history.length > 0 && (
            <div className="conversation">
              {history.map((turn, i) => (
                <div className="turn" key={i}>
                  <strong>{turn.question}</strong>
                  {(i !== history.length - 1 || !model) && (
                    <div>{turn.answer}</div>
                  )}
                </div>
              ))}
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  remember([]);
                  setModel("");
                  setPreview("");
                }}
              >
                Clear chat
              </button>
            </div>
          )}
          {(!ai || ask || action === "Custom") && operation !== "delete" && (
            <textarea
              disabled={busy}
              aria-label="Message"
              maxLength={ai ? 500 : 4000}
              placeholder={
                ai
                  ? ask
                    ? "Ask about this document…"
                    : "Describe the edit…"
                  : suggest
                    ? "Proposed replacement…"
                    : "Add a comment…"
              }
              value={body}
              onChange={(e) => write(e.target.value)}
            />
          )}
          {ai ? (
            <>
              <p>
                {detail?.browserAI
                  ? "Browser AI · Qwen 0.5B. The app prepares your prompt. Inference runs on this device after a one-time 491 MB download from Hugging Face."
                  : ask
                    ? "Sends the document and up to two prior exchanges. Editing the document resets context."
                    : full
                      ? "This sends the entire document to the configured model."
                      : "This sends your selection and instruction to the configured model."}
                Review before applying.
              </p>
              <button
                className="primary"
                disabled={
                  (!full && !quote) ||
                  busy ||
                  ((action === "Custom" || ask) && !body.trim())
                }
                onClick={generate}
              >
                <Sparkles />
                {busy
                  ? progress || "Working…"
                  : ask
                    ? "Ask question"
                    : preview
                      ? "Regenerate"
                      : "Generate preview"}
              </button>
              {model && (
                <div className="card">
                  <small>
                    {ask ? "Answer" : "Proposed edit"} · {model}
                  </small>
                  {!full && <Changes before={base} after={preview} />}
                  <textarea
                    disabled={busy}
                    maxLength={4000}
                    aria-label="AI preview"
                    value={preview}
                    onChange={(e) => setPreview(e.target.value)}
                  />
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={busy || !preview.trim()}
                      onClick={apply}
                    >
                      <Check />
                      {full ? "Append to document" : "Apply"}
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        setModel("");
                        setPreview("");
                      }}
                    >
                      {ask ? "Close preview" : "Discard"}
                    </button>
                    {!full && (
                      <button
                        disabled={busy || !preview.trim()}
                        onClick={() => post("suggestion", preview)}
                      >
                        Send as suggestion
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <button
              className="primary"
              disabled={
                busy ||
                (operation !== "delete" && !body.trim()) ||
                (suggest && !quote)
              }
              onClick={() =>
                post(
                  suggest ? "suggestion" : "comment",
                  operation === "delete" ? "Delete selected text" : body,
                )
              }
            >
              {suggest ? "Propose change" : "Post comment"}
            </button>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!ai && allRows.length > 0 && (
        <select
          aria-label="Filter by status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {(suggest
            ? ["all", "open", "accepted", "rejected"]
            : ["all", "open", "resolved"]
          ).map((status) => (
            <option key={status} value={status}>
              {status.charAt(0).toUpperCase() + status.slice(1)} (
              {
                allRows.filter((n) => status === "all" || status === n.status)
                  .length
              }
              )
            </option>
          ))}
        </select>
      )}
      {!ai &&
        (!rows.length ? (
          <p>
            {allRows.length
              ? "No matches for this filter."
              : "No " + mode.toLowerCase() + " yet."}
          </p>
        ) : (
          rows.map((n) => (
            <div
              className="card"
              id={"review-" + n.id}
              tabIndex={-1}
              key={n.id}
            >
              {n.status !== "removed" && (
                <b>
                  <Avatar id={n.uid} />
                  {names[n.uid]}
                  {suggest &&
                    !read &&
                    (detail?.role === "Owner" || n.uid === uid) && (
                      <button
                        className="remove-suggestion"
                        aria-label="Delete suggestion"
                        title="Delete suggestion"
                        disabled={busy}
                        onClick={() => removeSuggestion(n.id)}
                      >
                        <Trash2 size={16} /> Delete
                      </button>
                    )}
                </b>
              )}
              {!suggest && n.quote && <blockquote>{n.quote}</blockquote>}
              {n.span && (
                <button className="link" onClick={() => locate(n.span)}>
                  Show passage
                </button>
              )}
              {suggest && (
                <small>
                  {n.source === "ai" ? "AI · " : ""}
                  {n.operation === "after" ? "Insert after" : n.operation}
                </small>
              )}
              {suggest ? (
                <Changes
                  before={n.quote}
                  after={
                    n.operation === "delete"
                      ? ""
                      : n.operation === "after"
                        ? n.quote + n.text
                        : n.text
                  }
                />
              ) : (
                commentContent(n)
              )}
              {suggest ? (
                n.status === "open" && !read ? (
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => decide(n.id, "accept")}
                    >
                      Accept
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => decide(n.id, "reject")}
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <small>{n.status}</small>
                )
              ) : (
                <>
                  {notes
                    .filter((r) => r.parent === n.id)
                    .map((r) => (
                      <div key={r.id} className="reply">
                        <b>{names[r.uid]}</b>
                        {commentContent(r)}
                      </div>
                    ))}
                  {n.status === "resolved" && <small>Resolved</small>}
                  {!read && n.status !== "removed" && (
                    <button
                      className="link"
                      onClick={() =>
                        run(async () => {
                          await api(
                            path +
                              "/thread/" +
                              n.id +
                              "/" +
                              (n.status === "resolved" ? "open" : "resolved"),
                            "POST",
                          );
                          await reload();
                        })
                      }
                    >
                      {n.status === "resolved" ? "Reopen" : "Resolve"}
                    </button>
                  )}
                  {!read &&
                    n.status === "open" &&
                    (reply === n.id ? (
                      <>
                        <textarea
                          aria-label="Reply text"
                          value={answer}
                          onChange={(e) => setAnswer(e.target.value)}
                        />
                        <button
                          disabled={busy || !answer.trim()}
                          onClick={() => post("reply", answer, n.id)}
                        >
                          Send reply
                        </button>
                      </>
                    ) : (
                      <button
                        className="link"
                        onClick={() => {
                          respond(n.id);
                          setAnswer("");
                        }}
                      >
                        Reply
                      </button>
                    ))}
                </>
              )}
            </div>
          ))
        ))}
    </section>
  );
}
