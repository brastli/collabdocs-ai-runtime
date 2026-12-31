import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { api } from "./client";
import { Modal } from "./common";
import { Changes } from "./changes";

type Version = { id: number; title: string; label: string; created: number };
type Props = {
  path: string;
  editor: Editor;
  saved: boolean;
  close: () => void;
  restore: (id: string) => Promise<void>;
};

export function Versions({ path, editor, saved, close, restore }: Props) {
  const url = path + "/versions";
  const [list, setList] = useState<Version[]>([]);
  const [label, setLabel] = useState("");
  const [selected, select] = useState<{ item: Version; text: string }>();
  const [compare, toggle] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  async function run(action: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await action();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function reload() {
    setList(await api<Version[]>(url));
  }
  useEffect(() => {
    void run(reload);
  }, [url]);
  function preview(item: Version) {
    return run(async () => {
      const data = await api(url + "/" + item.id);
      const snapshot = new Y.Doc();
      try {
        Y.applyUpdate(
          snapshot,
          Uint8Array.from(atob(data.state), (c) => c.charCodeAt(0)),
        );
        const node = editor.schema.nodeFromJSON(
          yXmlFragmentToProsemirrorJSON(snapshot.getXmlFragment("default")),
        );
        select({
          item,
          text: node.textBetween(0, node.content.size, "\n", "\n"),
        });
        toggle(false);
      } finally {
        snapshot.destroy();
      }
    });
  }
  const now = selected
    ? editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", "\n")
    : "";
  return (
    <Modal title="Version history" close={close}>
      <div className="versions">
        {selected ? (
          <>
            <button disabled={busy} onClick={() => select(undefined)}>
              ← All versions
            </button>
            <h3>{selected.item.label}</h3>
            <p>
              {selected.item.title} ·{" "}
              {new Date(selected.item.created).toLocaleString()}
            </p>
            {now.length + selected.text.length < 12000 && (
              <label>
                <input
                  type="checkbox"
                  checked={compare}
                  onChange={(e) => toggle(e.target.checked)}
                />{" "}
                Compare text with current document
              </label>
            )}
            <div className="snapshot">
              {compare ? (
                <Changes before={selected.text} after={now} />
              ) : (
                selected.text || "Empty document"
              )}
            </div>
            <p>
              Restore creates a new document with the saved formatting. Sharing
              and discussion stay with the original.
            </p>
            <div className="actions">
              <button
                className="primary"
                disabled={busy || !saved}
                onClick={() =>
                  run(async () => {
                    const copy = await api(
                      url + "/" + selected.item.id + "/copy",
                      "POST",
                    );
                    await restore(copy.id);
                  })
                }
              >
                Restore as copy
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Permanently delete this saved version? The live document will stay unchanged.",
                    )
                  )
                    run(async () => {
                      await api(url + "/" + selected.item.id, "DELETE");
                      select(undefined);
                      await reload();
                    });
                }}
              >
                Delete version
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Save the latest synced document. Only the owner can see saved
              versions.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (saved && !busy && label.trim())
                  run(async () => {
                    await api(url, "POST", { title: label });
                    setLabel("");
                    await reload();
                  });
              }}
            >
              <input
                aria-label="Version name"
                placeholder="Before team review"
                maxLength={100}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
              <button
                className="primary"
                disabled={!saved || busy || !label.trim()}
              >
                Save version
              </button>
            </form>
            <p>
              {saved ? list.length + " of 20 versions" : "Waiting for sync…"}
            </p>
            {list.map((v) => (
              <button
                key={v.id}
                className="version-row"
                disabled={busy}
                onClick={() => preview(v)}
              >
                <strong>{v.label}</strong>
                <small>{new Date(v.created).toLocaleString()}</small>
              </button>
            ))}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
