import { memo } from "react";
import { diffWordsWithSpace } from "diff";
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { resolve } from "./anchors";
import type { Note } from "./client";

export const Changes = memo(function Changes({
  before,
  after,
}: {
  before: string;
  after: string;
}) {
  const parts = diffWordsWithSpace(before, after, { maxEditLength: 350 }) ?? [
    { removed: true, added: false, value: before },
    { removed: false, added: true, value: after },
  ];
  const changed = parts.filter((part) => part.added || part.removed);
  const delta = changed.reduce((size, part) => size + part.value.length, 0);
  if (
    before &&
    after &&
    (changed.length > 6 ||
      (delta > 45 && delta > (before.length + after.length) * 0.5))
  ) {
    return (
      <div className="changes split" aria-label="Change comparison">
        <small>Before</small>
        <del>{before}</del>
        <small>After</small>
        <ins>{after}</ins>
      </div>
    );
  }
  return (
    <div className="changes" aria-label="Change comparison">
      {before === after ? (
        <small>No changes</small>
      ) : (
        parts.map((part, i) =>
          part.removed ? (
            <del key={i}>{part.value}</del>
          ) : part.added ? (
            <ins key={i}>{part.value}</ins>
          ) : (
            part.value
          ),
        )
      )}
    </div>
  );
});

// View-only decorations never enter the shared document or its undo stack.
const reviewKey = new PluginKey<DecorationSet>("reviewRanges");
export const ReviewRanges = Extension.create({
  name: "reviewRanges",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: reviewKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, previous: DecorationSet) {
            return tr.getMeta(reviewKey) ?? previous.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: (state) => reviewKey.getState(state) },
      }),
    ];
  },
});

export function highlight(editor: Editor, notes: Note[]) {
  const decorations: Decoration[] = [];
  for (const n of notes) {
    if (n.status !== "open" || !n.span || n.kind !== "suggestion") continue;
    const range = resolve(editor, n.span);
    if (
      !range ||
      editor.state.doc.textBetween(range.from, range.to, "\n").trim() !==
        n.quote
    )
      continue;
    decorations.push(
      Decoration.inline(range.from, range.to, {
        class: "pending-edit",
        "data-suggestion": String(n.id),
        title: "Open suggestion",
      }),
    );
  }
  editor.view.dispatch(
    editor.state.tr
      .setMeta(reviewKey, DecorationSet.create(editor.state.doc, decorations))
      .setMeta("addToHistory", false),
  );
}
