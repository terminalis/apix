import { defaults, type Param, type Params } from "../ops/types";
import { button, el } from "./controls";
import { buildControls } from "./paramControls";

export function formDialog(title: string, params: Param[], initial: Params = {}): Promise<Params | null> {
  const values: Params = { ...defaults(params), ...initial };
  const { controls } = buildControls(params, values, () => {});
  const dialog = el("dialog", { class: "form-dialog" });
  return new Promise((resolve) => {
    const close = (result: Params | null) => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    dialog.append(
      el("h2", {}, title),
      el("div", { class: "op-controls" }, ...controls),
      el("div", { class: "row end" }, button("Cancel", () => close(null)), button("Apply", () => close(values), "primary")),
    );
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
