import {
  clearKey,
  downloadModel,
  keyPresent,
  megabytes,
  modelsStatus,
  providerSettings,
  removeModel,
  saveProviderSettings,
  setKey,
  type ModelStatus,
} from "../ai";
import { button, el } from "./controls";

export async function preferencesDialog(note = "") {
  const settings = providerSettings();
  const baseUrl = el("input", { type: "url", value: settings.baseUrl, placeholder: "https://api.example.com/v1" });
  const model = el("input", { type: "text", value: settings.model, placeholder: "model id" });
  const key = el("input", { type: "password", placeholder: "paste a key to replace", autocomplete: "off" });
  const keyState = el("span", { class: "unit" });
  const status = el("p", { class: "dialog-text" });
  const showKeyState = async () => (keyState.textContent = (await keyPresent()) ? "Key saved" : "No key");
  const report = (err: unknown) => (status.textContent = err instanceof Error ? err.message : String(err));

  const saveKey = button("Save key", async () => {
    try {
      await setKey(key.value);
      key.value = "";
      await showKeyState();
    } catch (err) {
      report(err);
    }
  });
  const clear = button("Clear key", async () => {
    try {
      await clearKey();
      await showKeyState();
    } catch (err) {
      report(err);
    }
  });

  const modelRows = el("div", { class: "model-rows" });
  const renderModels = async () => {
    const list = await modelsStatus();
    modelRows.replaceChildren(...list.map(modelRow));
  };
  const modelRow = (m: ModelStatus) => {
    const state = el("span", { class: "unit" }, m.present ? "Downloaded" : megabytes(m.size));
    const bar = el("progress", { max: 1, value: 0, hidden: true });
    const action = button(m.present ? "Remove" : "Download", async () => {
      action.disabled = true;
      try {
        if (m.present) await removeModel(m.id);
        else {
          bar.hidden = false;
          await downloadModel(m.id, (f) => (bar.value = f));
        }
        await renderModels();
      } catch (err) {
        report(err);
        action.disabled = false;
        bar.hidden = true;
      }
    });
    return el("div", { class: "model-row" }, el("span", { class: "field-label" }, m.name), state, bar, action);
  };

  const field = (label: string, input: HTMLElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), input);
  const dialog = el("dialog", { class: "form-dialog prefs-dialog" });
  const close = () => {
    saveProviderSettings({ baseUrl: baseUrl.value, model: model.value });
    dialog.close();
    dialog.remove();
  };
  dialog.append(
    el("h2", {}, "Preferences"),
    el(
      "div",
      { class: "op-controls" },
      ...(note ? [el("p", { class: "dialog-text" }, note)] : []),
      el("h3", {}, "AI provider"),
      el("p", { class: "dialog-text" }, "Generative fill and expand use an OpenAI-compatible image-edit endpoint (/images/edits) with your own key. The key is kept in the system credential store."),
      field("Base URL", baseUrl),
      field("Model", model),
      field("API key", key),
      el("div", { class: "row" }, keyState, saveKey, clear),
      el("h3", {}, "On-device models"),
      el("p", { class: "dialog-text" }, "Subject selection, AI masks, extract layers and super scale run on this computer. Models are downloaded from huggingface.co only when you choose. The high-quality subject model is used instead of the standard one when present."),
      modelRows,
      status,
    ),
    el("div", { class: "row end" }, button("Done", close, "primary")),
  );
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
  await Promise.all([showKeyState(), renderModels()]).catch(report);
}
