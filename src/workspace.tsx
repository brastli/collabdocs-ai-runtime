import { Versions } from "./versions";
import { ReviewRanges, highlight } from "./changes";
import { anchor } from "./anchors";
import { Markdown } from "@tiptap/markdown";
import { Ellipsis } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import {
  CloudCheck,
  PanelLeft,
  ChevronDown,
  UserPlus,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  RemoveFormatting,
  Lock,
  ChevronRight,
  Sparkles,
  MessageSquare,
  Copy,
  Check,
  PenLine,
} from "lucide-react";
import {
  api,
  names,
  colors,
  invite,
  type Session,
  type Doc,
  type Detail,
} from "./client";
import { Avatar, Modal } from "./common";
import { Review } from "./review";

type Props = {
  openCopy: (id: string) => void;
  session: Session;
  doc: Doc;
  refresh: () => Promise<void>;
  side: boolean;
  toggle: () => void;
  autoTitle: boolean;
  warn: (msg: string) => void;
};
export function Workspace(props: Props) {
  const { session, doc } = props;
  const [provider, setProvider] = useState<HocuspocusProvider>();
  const [status, update] = useState("Connecting…"),
    [members, setMembers] = useState<number[]>([]);
  useEffect(() => {
    const ydoc = new Y.Doc();
    const p = new HocuspocusProvider({
      url:
        (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/sync",
      name: doc.id,
      token: session.token,
      document: ydoc,
      onSynced: () => {
        setProvider(p);
        update("Saved");
      },
      onUnsyncedChanges: ({ number }) => update(number ? "Saving…" : "Saved"),
      onDisconnect: () => update("Reconnecting…"),
      onAuthenticationFailed: () => {
        update("Access changed");
        props.refresh().catch(() => {});
      },
      onAwarenessChange: ({ states }) =>
        queueMicrotask(() =>
          setMembers([
            ...new Set(
              states
                .map((s: any) => s.user?.id)
                .filter((id: any) => Number.isInteger(id) && names[id]),
            ),
          ]),
        ),
    });
    function leave(e: BeforeUnloadEvent) {
      if (p.hasUnsyncedChanges && doc.role !== "Viewer") {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("beforeunload", leave);
      p.destroy();
      ydoc.destroy();
    };
  }, []);
  return provider ? (
    <Sheet {...props} provider={provider} status={status} members={members} />
  ) : (
    <article>
      <div className="empty">
        {status}
        <button onClick={() => location.reload()}>Reconnect</button>
      </div>
    </article>
  );
}
function Sheet({
  openCopy,
  session,
  doc,
  provider,
  status,
  members,
  refresh,
  side,
  toggle,
  autoTitle,
  warn,
}: Props & {
  provider: HocuspocusProvider;
  status: string;
  members: number[];
}) {
  const [detail, set] = useState<Detail>(),
    [share, sharing] = useState(false),
    [copied, copy] = useState(-1),
    [panel, pane] = useState(""),
    [quote, capture] = useState(""),
    [span, track] = useState(""),
    [historyOpen, showHistory] = useState(false),
    [files, showFiles] = useState(false),
    [name, rename] = useState(doc.title);
  const title = useRef<HTMLInputElement>(null),
    uid = session.uid,
    read = doc.role === "Viewer",
    path = "docs/" + doc.id;
  const editor = useEditor({
    extensions: [
      Markdown,
      ReviewRanges,
      StarterKit.configure({
        undoRedo: false,
        trailingNode: false,
        link: false,
        heading: { levels: [1, 2, 3] },
      }),
      Collaboration.configure({ document: provider.document }),
      CollaborationCaret.configure({
        provider,
        user: { id: uid, name: names[uid], color: colors[uid] },
      }),
    ],
    editable: !read,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        "aria-label": "Document content",
        role: "textbox",
        "aria-multiline": "true",
      },
    },
  });
  const [target, focusNote] = useState<{ id: number }>();
  const pending =
    detail?.notes.filter(
      (n) => n.kind === "suggestion" && n.status === "open",
    ) || [];
  const pendingIds = pending.map((n) => n.id).join(",");
  useEffect(() => {
    if (!editor) return;
    const update = () => highlight(editor, pending);
    update();
    editor.on("update", update);
    return () => {
      editor.off("update", update);
    };
  }, [editor, pendingIds]);

  const request = useRef(0);
  async function reload() {
    const seq = ++request.current;
    const data = await api<Detail>(path);
    if (seq === request.current) set(data);
  }
  useEffect(() => {
    reload().catch((e) => warn(e.message));
    const t = setInterval(() => reload().catch(() => {}), 2200);
    if (autoTitle) title.current?.select();
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (document.activeElement !== title.current) rename(doc.title);
  }, [doc.title]);
  async function commit() {
    const value = name.trim() || "Untitled document";
    rename(value);
    if (value === doc.title) return;
    try {
      await api(path, "PATCH", { title: value });
      await refresh();
    } catch (e) {
      warn((e as Error).message);
      rename(doc.title);
    }
  }
  useEffect(() => {
    function save(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        title.current?.blur();
      }
    }
    window.addEventListener("keydown", save);
    return () => window.removeEventListener("keydown", save);
  }, []);
  function launch(mode: string) {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const value = editor.state.doc.textBetween(from, to, "\n").trim();
    track(anchor(editor));
    capture(value);
    pane(mode);
  }
  if (!editor) return null;
  return (
    <article>
      <header>
        {!side && (
          <button title="Open sidebar" onClick={toggle}>
            <PanelLeft />
          </button>
        )}
        <span className="crumb">
          {doc.owner === uid ? "My documents" : "Shared with me"}
          <ChevronRight />
        </span>
        <input
          aria-label="Document title"
          className="title"
          ref={title}
          value={name}
          readOnly={read}
          maxLength={100}
          onChange={(e) => rename(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") editor.commands.focus();
          }}
        />
        <span className="status" role="status">
          {read ? <Lock /> : <CloudCheck />}
          {read && status === "Saved" ? "View only" : status}
        </span>
        <div className="members">
          {members.map((i) => (
            <Avatar id={i} key={i} />
          ))}
        </div>
        <button
          title="Comments"
          aria-label="Comments"
          className={panel === "Comments" ? "active" : ""}
          onClick={() => launch("Comments")}
        >
          <MessageSquare />
          {detail?.notes.filter((n) => n.kind === "comment").length || ""}
        </button>
        <button
          className="primary"
          aria-label="Share"
          onClick={() => {
            sharing(true);
            copy(-1);
          }}
        >
          <UserPlus />
          <span className="share-label">Share</span>
        </button>
        <button
          aria-label="Document options"
          title="Document options"
          onClick={() => showFiles(true)}
        >
          <Ellipsis />
        </button>
      </header>
      {historyOpen && doc.role === "Owner" && (
        <Versions
          path={path}
          editor={editor}
          saved={status === "Saved"}
          close={() => showHistory(false)}
          restore={async (id) => {
            await refresh();
            openCopy(id);
          }}
        />
      )}
      {files && (
        <Modal title="Document options" close={() => showFiles(false)}>
          {doc.role === "Owner" && (
            <button
              className="person"
              onClick={() => {
                showFiles(false);
                showHistory(true);
              }}
            >
              Version history
            </button>
          )}
          {["docx", "txt", "md"].map((ext) => (
            <button
              key={ext}
              className="person"
              onClick={async () => {
                let blob: Blob;
                try {
                  blob =
                    ext === "docx"
                      ? await (
                          await import("./word")
                        ).exportWord(editor.getJSON(), name)
                      : new Blob(
                          [
                            ext === "md"
                              ? editor.getMarkdown()
                              : editor.getText(),
                          ],
                          { type: "text/plain;charset=utf-8" },
                        );
                } catch {
                  showFiles(false);
                  warn("Export failed. Check your connection and try again.");
                  return;
                }
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = name + "." + ext;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                showFiles(false);
              }}
            >
              Export{" "}
              {ext === "docx"
                ? "Word (.docx)"
                : ext === "md"
                  ? "Markdown"
                  : "plain text"}
            </button>
          ))}
          {doc.role === "Owner" && (
            <button
              className="person"
              style={{ color: "#ab3232" }}
              onClick={async () => {
                if (
                  !confirm(
                    "Permanently delete this document and all discussion?",
                  )
                )
                  return;
                showFiles(false);
                try {
                  await api(path, "DELETE");
                  await refresh();
                } catch (e) {
                  warn((e as Error).message);
                }
              }}
            >
              Delete document
            </button>
          )}
        </Modal>
      )}
      <Toolbar
        count={pending.length}
        editor={editor}
        read={read}
        launch={launch}
      />
      <div className="desk">
        <div className="canvas">
          <div className="paper">
            {!!doc.cover && <img className="cover" src="/lake.svg" alt="" />}
            <EditorContent
              editor={editor}
              onClick={(event) => {
                const mark = (event.target as HTMLElement).closest<HTMLElement>(
                  "[data-suggestion]",
                );
                if (mark && editor.state.selection.empty) {
                  launch("Suggestions");
                  focusNote({ id: Number(mark.dataset.suggestion) });
                }
              }}
            />
          </div>
        </div>
        {panel && (
          <Review
            target={target}
            uid={uid}
            key={panel}
            mode={panel}
            quote={quote}
            span={span}
            detail={detail}
            reload={reload}
            editor={editor}
            read={read}
            path={path}
            close={() => {
              pane("");
              focusNote(undefined);
            }}
            launch={launch}
            warn={warn}
          />
        )}
      </div>
      <footer>
        <span>
          {doc.role} · Owned by {names[doc.owner]}
        </span>
        <span>{members.length} online</span>
        <span>{editor.getText().match(/\S+/g)?.length || 0} words</span>
      </footer>
      {share && detail && (
        <Modal title="Share document" close={() => sharing(false)}>
          <p>{name}</p>
          {names.map((n, i) => (
            <div className="person" key={i}>
              <Avatar id={i} />
              {n}
              {i === doc.owner ? (
                <small>Owner</small>
              ) : doc.role === "Owner" ? (
                <select
                  aria-label={n}
                  value={detail.grants[i] || "None"}
                  onChange={async (e) => {
                    try {
                      await api(path + "/access", "PUT", {
                        uid: i,
                        role: e.target.value,
                      });
                      await reload();
                      copy(-1);
                    } catch (err) {
                      warn((err as Error).message);
                    }
                  }}
                >
                  <option value="None">No access</option>
                  <option>Viewer</option>
                  <option>Editor</option>
                </select>
              ) : (
                <small>{detail.grants[i] || "No access"}</small>
              )}
              {doc.role === "Owner" && detail.grants[i] && (
                <button
                  title={"Copy demo link for " + n}
                  onClick={async () => {
                    const url = invite(session.space, i, doc.id);
                    try {
                      await navigator.clipboard.writeText(url);
                      copy(i);
                    } catch {
                      prompt("Copy demo link", url);
                    }
                  }}
                >
                  {copied === i ? <Check /> : <Copy />}
                </button>
              )}
            </div>
          ))}
          <p>
            {copied >= 0
              ? "Link copied. Open it in another browser to collaborate. "
              : ""}
            Demo links allow account switching within this workspace. Use sample
            content only.
          </p>
          <button className="primary new" onClick={() => sharing(false)}>
            Done
          </button>
        </Modal>
      )}
    </article>
  );
}
function Toolbar({
  count,
  editor: ed,
  read,
  launch,
}: {
  count: number;
  editor: Editor;
  read: boolean;
  launch: (m: string) => void;
}) {
  const tools = [
    [Undo2, "Undo", () => ed.chain().focus().undo().run(), ""],
    [Redo2, "Redo", () => ed.chain().focus().redo().run(), ""],
    null,
    [Bold, "Bold", () => ed.chain().focus().toggleBold().run(), "bold"],
    [Italic, "Italic", () => ed.chain().focus().toggleItalic().run(), "italic"],
    [
      Underline,
      "Underline",
      () => ed.chain().focus().toggleUnderline().run(),
      "underline",
    ],
    [
      Strikethrough,
      "Strikethrough",
      () => ed.chain().focus().toggleStrike().run(),
      "strike",
    ],
    null,
    [
      List,
      "Bullet list",
      () => ed.chain().focus().toggleBulletList().run(),
      "bulletList",
    ],
    [
      ListOrdered,
      "Numbered list",
      () => ed.chain().focus().toggleOrderedList().run(),
      "orderedList",
    ],
    [
      Quote,
      "Block quote",
      () => ed.chain().focus().toggleBlockquote().run(),
      "blockquote",
    ],
    null,
    [
      RemoveFormatting,
      "Clear formatting",
      () => ed.chain().focus().clearNodes().unsetAllMarks().run(),
      "",
    ],
  ] as const;
  const level =
    [1, 2, 3].find((i) => ed.isActive("heading", { level: i })) || 0;
  return (
    <div className="bar">
      <div className="format-tools" role="group" aria-label="Text formatting">
        {tools.map((item, i) => {
          if (i === 2)
            return (
              <label className="style" key={i}>
                <select
                  aria-label="Text style"
                  disabled={read}
                  value={level}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (n)
                      ed.chain()
                        .focus()
                        .setHeading({ level: n as 1 | 2 | 3 })
                        .run();
                    else ed.chain().focus().setParagraph().run();
                  }}
                >
                  <option value="0">Normal text</option>
                  {[1, 2, 3].map((l) => (
                    <option key={l} value={l}>
                      Heading {l}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
            );
          if (!item) return <i key={i} />;
          const [Icon, label, fn, mark] = item;
          return (
            <button
              key={i}
              aria-label={label}
              title={label}
              className={mark && ed.isActive(mark) ? "active" : ""}
              disabled={
                read ||
                (i === 0 && !ed.can().undo()) ||
                (i === 1 && !ed.can().redo())
              }
              onMouseDown={(e) => e.preventDefault()}
              onClick={fn}
            >
              <Icon />
            </button>
          );
        })}
      </div>
      <i />
      <button
        aria-label="Suggest"
        title="Suggestions"
        onClick={() => launch("Suggestions")}
      >
        <PenLine />
        Suggest {count > 0 && <span className="pending-count">{count}</span>}
      </button>
      <button
        className="ai"
        disabled={read}
        onClick={() => launch("AI assistant")}
      >
        <Sparkles />
        AI assistant
      </button>
    </div>
  );
}
