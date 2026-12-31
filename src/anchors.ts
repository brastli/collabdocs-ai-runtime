import type { Editor } from "@tiptap/react";
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";

export function anchor(editor: Editor) {
  // AllSelection includes the outer document boundaries. Anchor actual text.
  let { from, to } = editor.state.selection;
  const lo = from,
    hi = to;
  let first: number | undefined, last: number | undefined;
  editor.state.doc.nodesBetween(lo, hi, (node, pos) => {
    if (node.isText) {
      first ??= Math.max(pos, lo);
      last = Math.min(pos + node.nodeSize, hi);
    }
  });
  if (first !== undefined && last !== undefined) {
    from = first;
    to = last;
  }
  if (from === to) return "";
  const { type, binding } = ySyncPluginKey.getState(editor.state)!;
  return JSON.stringify(
    [from, to].map((pos) =>
      Y.relativePositionToJSON(
        absolutePositionToRelativePosition(pos, type, binding.mapping),
      ),
    ),
  );
}
export function resolve(editor: Editor, span: string) {
  try {
    const { type, binding } = ySyncPluginKey.getState(editor.state)!;
    const [from, to] = JSON.parse(span).map((p: any) =>
      relativePositionToAbsolutePosition(
        type.doc!,
        type,
        Y.createRelativePositionFromJSON(p),
        binding.mapping,
      ),
    );
    if (
      from != null &&
      to != null &&
      from < to &&
      to <= editor.state.doc.content.size
    )
      return { from, to };
  } catch {}
  return null;
}
