import type { JSONContent } from "@tiptap/core";
import {
  Document,
  Paragraph,
  TextRun,
  HeadingLevel,
  LevelFormat,
  Packer,
  type ILevelsOptions,
} from "docx";

export async function exportWord(root: JSONContent, title: string) {
  const children: Paragraph[] = [];
  const config: { reference: string; levels: ILevelsOptions[] }[] = [];
  const headings = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
  ];
  function block(node: JSONContent, depth = 0, quote = false, list?: string) {
    const content = node.content || [];
    if (node.type === "orderedList" || node.type === "bulletList") {
      const ordered = node.type === "orderedList";
      const reference = "list-" + config.length;
      const level = Math.min(depth, 8);
      config.push({
        reference,
        levels: [
          {
            level,
            format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
            text: ordered ? "%" + (level + 1) + "." : "•",
            start: ordered ? (node.attrs?.start ?? 1) : 1,
            style: {
              paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } },
            },
          },
        ],
      });
      for (const item of content) {
        item.content?.forEach((part, i) =>
          block(part, depth + 1, quote, i === 0 ? reference : undefined),
        );
      }
      return;
    }
    if (node.type === "doc" || node.type === "blockquote") {
      content.forEach((part) =>
        block(part, depth, quote || node.type === "blockquote"),
      );
      return;
    }
    const runs = content.flatMap((part) => {
      if (part.type === "hardBreak") return [new TextRun({ break: 1 })];
      const marks = new Set(part.marks?.map((m) => m.type));
      return (part.text ?? "").split("\n").map(
        (text, i) =>
          new TextRun({
            text,
            break: i ? 1 : undefined,
            bold: marks.has("bold") || undefined,
            italics: marks.has("italic") || undefined,
            underline: marks.has("underline") ? {} : undefined,
            strike: marks.has("strike") || undefined,
            font:
              marks.has("code") || node.type === "codeBlock"
                ? "Consolas"
                : undefined,
            color: quote ? "486273" : undefined,
          }),
      );
    });
    children.push(
      new Paragraph({
        children: runs,
        thematicBreak: node.type === "horizontalRule",
        heading:
          node.type === "heading"
            ? headings[(node.attrs?.level ?? 1) - 1]
            : undefined,
        numbering: list
          ? { reference: list, level: Math.min(depth - 1, 8) }
          : undefined,
        indent: quote && !list ? { left: 540 } : undefined,
        spacing: { after: list ? 60 : 160 },
      }),
    );
  }
  block(root);
  return Packer.toBlob(
    new Document({
      title,
      creator: "CollabDocs AI",
      numbering: { config },
      sections: [{ children }],
    }),
  );
}
