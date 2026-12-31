import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Check,
  ChevronsUpDown,
  FileText,
  PanelLeft,
  Plus,
  Search,
  Upload,
  Users,
  X,
} from "lucide-react";
import { api, signIn, names, type Session, type Doc } from "./client";
import { Workspace } from "./workspace";
import "./style.css";

import { Avatar, Modal } from "./common";
const link = new URLSearchParams(location.hash.slice(1));
function Home() {
  const [session, setSession] = useState<Session>(),
    [docs, setDocs] = useState<Doc[]>([]),
    [id, select] = useState(""),
    [search, filter] = useState("");
  const [menu, setMenu] = useState(false),
    [side, toggle] = useState(innerWidth >= 800),
    [error, warn] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    const narrow = matchMedia("(max-width: 799px)");
    const layout = () => toggle(!narrow.matches);
    const viewport = window.visualViewport;
    const resize = () => {
      const root = document.documentElement;
      if (narrow.matches && viewport && viewport.scale === 1) {
        root.style.setProperty("--app-height", viewport.height + "px");
      } else root.style.removeProperty("--app-height");
    };
    narrow.addEventListener("change", layout);
    viewport?.addEventListener("resize", resize);
    resize();
    return () => {
      narrow.removeEventListener("change", layout);
      viewport?.removeEventListener("resize", resize);
    };
  }, []);
  const file = useRef<HTMLInputElement>(null),
    newId = useRef(""),
    user = session?.uid ?? 0;
  const doc = docs.find((d) => d.id === id);
  function open(key: string) {
    select(key);
    sessionStorage.last = key;
    if (innerWidth < 800) toggle(false);
  }
  async function start(uid: number, space: string, preferred = "") {
    try {
      warn("");
      setMenu(false);
      setLoading(true);
      setSession(undefined);
      setDocs([]);
      filter("");
      const next = await signIn(uid, space).catch(async (e) => {
        if (!space || e.message !== "Unknown demo workspace") throw e;
        warn("The previous demo expired. A new workspace has been opened.");
        return signIn(0, "");
      });
      const list = await api<Doc[]>("docs");
      setSession(next);
      setDocs(list);
      open(
        list.find((d) => d.id === preferred)?.id ||
          list.find((d) => d.cover)?.id ||
          list[0]?.id ||
          "",
      );
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    start(
      Number(link.get("user") || sessionStorage.uid || 0),
      link.get("space") || sessionStorage.space || localStorage.space || "",
      link.get("doc") || sessionStorage.last,
    );
  }, []);
  async function refresh() {
    const rows = await api<Doc[]>("docs");
    setDocs(rows);
  }
  useEffect(() => {
    if (!session) return;
    let live = true;
    const timer = setInterval(async () => {
      try {
        const rows = await api<Doc[]>("docs");
        if (live) setDocs(rows);
      } catch {}
    }, 3500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [session]);
  const [importing, setImporting] = useState(false);
  async function create(f?: File) {
    if (f) setImporting(true);
    const word = f && /\.docx$/i.test(f.name);
    try {
      let title = "Untitled document",
        initial = "";
      if (word) {
        if (f.size > 5 * 1024 * 1024)
          throw Error("Choose a DOCX file up to 5 MB.");
        title = f.name.slice(0, -5).trim().slice(0, 100) || "Imported document";
      } else if (f) {
        if (!/\.(txt|md)$/i.test(f.name) || f.size > 65536)
          throw Error(
            "Choose a .docx (5 MB) or a UTF-8 .txt or .md file (64 KB).",
          );
        try {
          initial = new TextDecoder("utf-8", { fatal: true }).decode(
            await f.arrayBuffer(),
          );
        } catch {
          throw Error("This file is not UTF-8 text.");
        }
        title =
          f.name
            .replace(/\.(txt|md)$/i, "")
            .trim()
            .slice(0, 100) || "Imported document";
      }
      const d = word
        ? await api("import-word?title=" + encodeURIComponent(title), "POST", f)
        : await api("docs", "POST", {
            title,
            initial,
            markdown: !!f && /\.md$/i.test(f.name),
          });
      newId.current = d.id;
      filter("");
      await refresh();
      open(d.id);
      warn("");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setImporting(false);
    }
  }
  return (
    <main>
      {side && (
        <>
          <div className="shade" onClick={() => toggle(false)} />
          <aside>
            <div className="brand">
              <img width="32" src="/favicon.svg" alt="" />
              CollabDocs<span>AI</span>
              <button title="Close sidebar" onClick={() => toggle(false)}>
                <PanelLeft />
              </button>
            </div>
            <button
              className="primary new"
              disabled={!session}
              onClick={() => create()}
            >
              <Plus />
              New document
            </button>
            <button
              className="import"
              disabled={!session || importing}
              title="DOCX up to 5 MB · UTF-8 TXT or Markdown up to 64 KB"
              onClick={() => file.current?.click()}
            >
              <Upload />
              {importing ? "Importing…" : "Import"}{" "}
              <small>.docx · .txt · .md</small>
            </button>
            <input
              hidden
              type="file"
              accept=".docx,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              ref={file}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) create(f);
              }}
            />
            <label className="search">
              <Search />
              <input
                placeholder="Search documents"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
              {search && (
                <button aria-label="Clear" onClick={() => filter("")}>
                  <X />
                </button>
              )}
            </label>
            <nav>
              {["My documents", "Shared with me"].map((name, i) => {
                const rows = docs.filter(
                  (d) =>
                    (d.owner === user) === (i === 0) &&
                    d.title.toLowerCase().includes(search.toLowerCase()),
                );
                return (
                  <section key={name}>
                    <h4>
                      {name}
                      <small>{rows.length}</small>
                    </h4>
                    {rows.map((d) => (
                      <button
                        key={d.id}
                        className={id === d.id ? "selected" : ""}
                        title={d.title}
                        onClick={() => {
                          newId.current = "";
                          open(d.id);
                        }}
                      >
                        <FileText />
                        <span>{d.title}</span>
                        {i ? <Avatar id={d.owner} /> : null}
                      </button>
                    ))}
                    {!rows.length && (
                      <small>
                        {search ? "No matches" : "No documents yet"}
                      </small>
                    )}
                  </section>
                );
              })}
            </nav>
            <button className="account" onClick={() => setMenu(true)}>
              <Avatar id={user} />
              <div>
                {names[user]}
                <small>Switch demo account</small>
              </div>
              <ChevronsUpDown />
            </button>
          </aside>
        </>
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
          <button onClick={() => warn("")}>
            <X />
          </button>
        </div>
      )}
      {session && doc ? (
        <Workspace
          openCopy={open}
          key={session.token + doc.id + doc.role}
          session={session}
          doc={doc}
          refresh={refresh}
          side={side}
          toggle={() => toggle(true)}
          autoTitle={newId.current === doc.id}
          warn={warn}
        />
      ) : (
        <article>
          <header>
            {!side && (
              <button title="Open sidebar" onClick={() => toggle(true)}>
                <PanelLeft />
              </button>
            )}
            Workspace
          </header>
          <div className="empty">
            <Users />
            {loading
              ? "Opening workspace…"
              : session
                ? "Choose a document or create your first draft."
                : "Workspace unavailable."}
            {!loading && (
              <button
                className="primary"
                onClick={() => (session ? create() : start(0, ""))}
              >
                {session ? "New document" : "Start fresh demo"}
              </button>
            )}
          </div>
        </article>
      )}
      {menu && (
        <Modal title="Switch account" close={() => setMenu(false)}>
          <p>
            Anyone with a demo link can switch accounts in this workspace. Use
            sample content only.
          </p>
          {names.map((n, i) => (
            <button
              className="person"
              key={i}
              onClick={() => start(i, session?.space || "", id)}
            >
              <Avatar id={i} />
              {n}
              {i === user && <Check />}
            </button>
          ))}
        </Modal>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Home />);
