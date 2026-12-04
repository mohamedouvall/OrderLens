export const practiceClosedKey = "orderlens:practice-closed";
export const practiceIsClosed = () =>
  typeof localStorage !== "undefined" &&
  localStorage.getItem(practiceClosedKey) === "1";
export const practiceRequested =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("workspace") === "practice";
export const practice = practiceRequested && !practiceIsClosed();
export const apiRoot = practice ? "/api/practice/v1" : "/api/v1";
export const updateKey = "orderlens:updated:" + apiRoot;

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiRoot + path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : "Invalid request. Check the entered values.",
    );
  }
  const result = await response.json();
  if (
    init?.method &&
    init.method !== "GET" &&
    !["/imports/preview", "/exports/picking-list"].includes(path)
  ) {
    localStorage.setItem(
      updateKey,
      JSON.stringify({ path, id: crypto.randomUUID() }),
    );
  }
  return result;
}
