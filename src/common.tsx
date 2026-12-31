import React, { useRef, useEffect } from "react";
import { X } from "lucide-react";
import { names } from "./client";
export function Avatar({ id }: { id: number }) {
  return (
    <span title={names[id]} className={"avatar a" + id}>
      {names[id]?.split(" ").map((s) => s[0])}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div>
        <h2>
          {title}
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </h2>
        {children}
      </div>
    </dialog>
  );
}
