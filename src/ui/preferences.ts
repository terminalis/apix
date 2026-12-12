import {
  clearKey,
  downloadModel,
  keyState,
  megabytes,
  modelsStatus,
  providerSettings,
  removeModel,
  saveProviderSettings,
  setKey,
  type KeyState,
  type ModelStatus,
} from "../ai";
import { button, el } from "./controls";

export async function preferencesDialog(note = "") {
  const settings = providerSettings();
  const baseUrl = el("input", { type: "url", value: settings.baseUrl, placeholder: "https://api.example.com/v1" });
  const model = el("input", { type: "text", value: settings.model, placeholder: "model id" });
  const key = el("input", { type: "password", placeholder: "paste a key to replace", autocomplete: "off" });
  const keyLabel = el("span", { class: "unit" });
  const status = el("p", { class: "dialog-text" });
  const keyLabels: Record<KeyState, string> = {
    saved: "Key saved",
    session: "Key kept until Apix quits",
    none: "No key",
  };
  const showKeyState = (state: KeyState) => (keyLabel.textContent = keyLabels[state]);
  const refreshKeyState = async () => showKeyState(await keyState());
  const report = (err: unknown) => (status.textContent = err instanceof Error ? err.message : String(err));

  const saveKey = button("Save key", async () => {
    try {
      showKeyState(await setKey(key.value));
      key.value = "";
    } catch (err) {
      report(err);
    }
  });
  const clear = button("Clear key", async () => {
    try {
      await clearKey();
      showKeyState("none");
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
      el("p", { class: "dialog-text" }, "Generative fill and expand use an OpenAI-compatible image-edit endpoint (/images/edits) with your own key. The key is kept on this computer, protected by your system's credential store."),
      field("Base URL", baseUrl),
      field("Model", model),
      field("API key", key),
      el("div", { class: "row" }, keyLabel, saveKey, clear),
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
  await Promise.all([refreshKeyState(), renderModels()]).catch(report);
}
