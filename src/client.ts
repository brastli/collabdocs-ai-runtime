export const names = ["Maya Chen", "Alex Morgan", "Sam Rivera"];
export const colors = ["#087869", "#8561c1", "#c76b32"];
export type Session = { token: string; space: string; uid: number };
export type Doc = {
  cover: number;
  id: string;
  title: string;
  owner: number;
  role: "Owner" | "Editor" | "Viewer";
  updated: number;
};
export type Note = {
  id: number;
  kind: string;
  uid: number;
  text: string;
  quote: string;
  operation: string;
  span: string;
  source: string;
  parent: number | null;
  status: string;
};
export type Detail = Doc & {
  browserAI?: boolean;
  grants: Record<number, string>;
  notes: Note[];
};
export async function api<T = any>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + sessionStorage.token,
      "Content-Type":
        data instanceof File
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : "application/json",
    },
    body: data instanceof File ? data : JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Error(
      typeof error.detail === "string"
        ? error.detail
        : "Request failed (" +
            response.status +
            "). Check your input or retry.",
    );
  }
  return response.json();
}
export async function signIn(uid: number, space: string) {
  const session = await api<Session>("login", "POST", { space, uid });
  sessionStorage.token = session.token;
  sessionStorage.uid = uid;
  sessionStorage.space = session.space;
  localStorage.space = session.space;
  history.replaceState({}, "", location.pathname);
  return session;
}
export function invite(space: string, uid: number, id: string) {
  return (
    location.origin +
    "/#" +
    new URLSearchParams({ space, user: String(uid), doc: id })
  );
}
