import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { DatabaseSync } from "node:sqlite";
import { Server } from "@hocuspocus/server";
import { TiptapTransformer } from "@hocuspocus/transformer";
import * as Y from "yjs";

const db = new DatabaseSync(process.env.DB_PATH || "data/docs.db");
db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL");
const permission =
  db.prepare(`SELECT CASE WHEN d.owner=s.uid THEN 'Owner' ELSE g.role END AS role
 FROM sessions s JOIN docs d ON s.space=d.space
 LEFT JOIN grants g ON g.uid=s.uid AND g.doc=d.id WHERE s.token=? AND d.id=?`);
const role = (token, name) => permission.get(token, name)?.role;
const store = db.prepare("UPDATE docs SET state=?,updated=? WHERE id=?");
function save(name, doc) {
  store.run(Y.encodeStateAsUpdate(doc), Date.now(), name);
}

function seed(text) {
  const line = (value, type = "paragraph", level = 2) => ({
    type,
    attrs: type === "heading" ? { level } : undefined,
    content: value ? [{ type: "text", text: value }] : [],
  });
  return {
    type: "doc",
    content:
      text !== null
        ? text.split(/\r\n?|\n/).map((s) => line(s))
        : [
            line("Team retreat plan", "heading", 1),
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "September 18–20",
                  marks: [{ type: "bold" }],
                },
                { type: "text", text: "   ·   Lake Tahoe, California" },
              ],
            },
            line(
              "Three days away from our screens to reconnect, get outside, and decide what we want to build together this fall.",
            ),
            line("Goals for the retreat", "heading"),
            {
              type: "bulletList",
              content: [
                "Get to know teammates outside our project groups.",
                "Agree on three priorities for the next quarter.",
                "Leave time for a long hike by the lake.",
              ].map((t) => ({ type: "listItem", content: [line(t)] })),
            },
            line("Friday · Arrival", "heading"),
            line(
              "Check in at the lodge at 3 PM. We’ll meet on the terrace for dinner at sunset.",
            ),
            line("Saturday · Workshop", "heading"),
            line(
              "Bring one customer story and a question for the team. We’ll compare notes after breakfast.",
            ),
          ],
  };
}

// A proposal may only replace one unambiguous passage in a single Y.XmlText.
// Run the check and mutation on the same event loop as incoming Yjs updates.
function locate(fragment, quote) {
  const matches = [];
  function visit(node) {
    if (node instanceof Y.XmlText) {
      const str = node
        .toDelta()
        .map((d) => d.insert)
        .join("");
      for (
        let at = str.indexOf(quote);
        at >= 0;
        at = str.indexOf(quote, at + 1)
      )
        matches.push([node, at]);
    } else if (node.toArray) node.toArray().forEach(visit);
  }
  visit(fragment);
  return matches.length === 1 ? matches[0] : null;
}
const server = new Server({
  port: Number(process.env.SYNC_PORT || 1234),
  address: process.env.SYNC_HOST || "127.0.0.1",
  async onAuthenticate({ token, documentName, connectionConfig }) {
    const r = role(token, documentName);
    if (!r) throw Error("No access");
    connectionConfig.readOnly = r === "Viewer";
    return { token, role: r };
  },
  async beforeHandleMessage({ context, documentName, connection }) {
    if (role(context.token, documentName) !== context.role) {
      connection.readOnly = true;
      throw Error("Access changed");
    }
  },
  async onLoadDocument({ documentName }) {
    const row = db
      .prepare("SELECT state,initial FROM docs WHERE id=?")
      .get(documentName);
    if (row.state) {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, row.state);
      return doc;
    }
    if (
      db.prepare("SELECT 1 FROM word_imports WHERE doc=?").get(documentName)
    ) {
      const word = TiptapTransformer.toYdoc(JSON.parse(row.initial), "default");
      save(documentName, word);
      return word;
    }
    let doc;
    try {
      const md = db
        .prepare("SELECT 1 FROM markdown_imports WHERE doc=?")
        .get(documentName);
      const body =
        md && row.initial
          ? new MarkdownManager({
              extensions: [StarterKit.configure({ link: false })],
            }).parse(row.initial)
          : seed(row.initial);
      doc = TiptapTransformer.toYdoc(body, "default");
    } catch {
      doc = TiptapTransformer.toYdoc(seed(row.initial), "default");
    }
    save(documentName, doc);
    return doc;
  },
  async onChange({ documentName, document }) {
    save(documentName, document);
  },
  async onRequest({ request, response, instance }) {
    const match = request.url.match(/^\/accept\/([a-f0-9]{32})\/(\d+)$/);
    if (!match || request.method !== "POST") return;
    const [, name, id] = match;
    const token = request.headers.authorization?.replace(/^Bearer /, "") || "";
    const doc = instance.documents.get(name);
    let status = 409;
    try {
      db.exec("BEGIN IMMEDIATE");
      const note = db
        .prepare(
          "SELECT notes.*,operation,span FROM notes LEFT JOIN anchors ON anchors.note=notes.id WHERE doc=? AND id=? AND kind='suggestion' AND status='open'",
        )
        .get(name, id);
      if (doc && note && ["Owner", "Editor"].includes(role(token, name))) {
        let hit = locate(doc.getXmlFragment("default"), note.quote);
        if (note.span) {
          const [start, end] = JSON.parse(note.span).map((p) =>
            Y.createAbsolutePositionFromRelativePosition(
              Y.createRelativePositionFromJSON(p),
              doc,
            ),
          );
          if (!start || !end) hit = null;
          else if (start.type instanceof Y.XmlText && end.type === start.type) {
            const value = start.type
              .toDelta()
              .map((d) => d.insert)
              .join("")
              .slice(start.index, end.index);
            hit =
              value.trim() === note.quote
                ? [start.type, start.index + value.indexOf(note.quote)]
                : null;
          }
        }
        if (hit) {
          const [text, pos] = hit;
          doc.transact(() => {
            if (note.operation === "after")
              text.insert(pos + note.quote.length, note.text);
            else if (note.operation === "delete")
              text.delete(pos, note.quote.length);
            else {
              text.insert(pos, note.text);
              text.delete(pos + note.text.length, note.quote.length);
            }
          });
          save(name, doc);
          db.prepare("UPDATE notes SET status='accepted' WHERE id=?").run(id);
          status = 200;
        }
      }
      db.exec("COMMIT");
    } catch (err) {
      if (db.isTransaction) db.exec("ROLLBACK");
      console.error(err);
      status = 500;
    }
    response.writeHead(status);
    response.end();
    throw null;
  },
});
// Disconnect idle sockets too, including clients that never send another update.
setInterval(() => {
  for (const [name, doc] of server.hocuspocus.documents) {
    for (const c of doc.getConnections()) {
      if (c.context?.token && role(c.context.token, name) !== c.context.role)
        c.close();
    }
  }
}, 1000).unref();
await server.listen();
