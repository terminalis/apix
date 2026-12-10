import { button, el } from "./controls";

export async function noticesDialog() {
  const text = el("pre", { tabIndex: 0 });
  const dialog = el("dialog", { class: "notices-dialog" });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(el("h2", {}, "Third-party notices"), text, el("div", { class: "row end" }, button("Close", close, "primary")));
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
  const response = await fetch(new URL("../../THIRD_PARTY_NOTICES.txt", import.meta.url));
  text.textContent = await response.text();
}
