import { createGlueButton, createPanel } from "@openwar3/ui/dom";
import { MAP_LOAD_STAGES, type MapLoadReport } from "../game/mapLoad";
import { wc3ToPlain } from "./wc3Text";
import { isAndroidApp } from "../assets/nativeInstall";

// Like the install gate, a load error cannot depend on the assets that just failed to read.
// Use our drawn UI kit (packages/ui), outside #ui so a half-built match cannot hide it.
export function showMapLoadFailure(report: MapLoadReport, onReturn: () => Promise<void>): void {
  const zh = navigator.language.toLowerCase().startsWith("zh");
  const text = (cn: string, en: string): string => zh ? cn : en;
  const previousFocus = document.activeElement as HTMLElement | null;
  const scrim = document.createElement("div");
  scrim.className = "map-load-failure";
  scrim.setAttribute("role", "alertdialog");
  scrim.setAttribute("aria-modal", "true");
  scrim.setAttribute("aria-labelledby", "map-load-failure-title");
  const panel = createPanel("section", "map-load-failure-panel");
  const title = document.createElement("h1");
  title.id = "map-load-failure-title";
  title.className = "ow3-heading";
  title.textContent = text("地图加载失败", "Map could not be loaded");
  const map = document.createElement("p");
  map.className = "map-load-failure-map";
  map.textContent = wc3ToPlain(report.map);
  const stage = document.createElement("p");
  stage.textContent = `${text("失败阶段", "Stage")}: ${MAP_LOAD_STAGES[report.stage][zh ? 0 : 1]}`;
  const reason = document.createElement("p");
  reason.className = "map-load-failure-reason";
  reason.textContent = report.error;
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = text("诊断信息", "Diagnostic details");
  const diagnostic = JSON.stringify(report, null, 2);
  const output = document.createElement("textarea");
  output.readOnly = true;
  output.value = diagnostic;
  output.setAttribute("aria-label", summary.textContent);
  output.spellcheck = false;
  details.append(summary, output);
  const status = document.createElement("p");
  status.className = "map-load-failure-status";
  status.setAttribute("role", "status");
  const actions = document.createElement("div");
  actions.className = "map-load-failure-actions";
  const copy = createGlueButton({
    label: text("复制诊断", "Copy details"),
    onClick: () => void (async () => {
      try {
        await navigator.clipboard.writeText(diagnostic);
        status.textContent = text("诊断信息已复制。", "Diagnostic details copied.");
      } catch {
        details.open = true;
        output.focus();
        output.select();
        status.textContent = text("请长按选中的文字复制诊断信息。", "Copy the selected diagnostic text.");
      }
    })(),
  });
  const download = createGlueButton({
    label: text("保存诊断", "Save details"),
    onClick: () => {
      const url = URL.createObjectURL(new Blob([diagnostic], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "OpenWar3-map-load-error.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  let returning = false;
  const back = createGlueButton({
    label: text("返回菜单", "Return to menu"), bordered: true,
    onClick: () => void leave(),
  });
  const leave = async (): Promise<void> => {
    if (returning) return;
    returning = true;
    back.setDisabled(true);
    status.textContent = text("正在恢复菜单…", "Restoring menu…");
    try {
      await onReturn();
      window.removeEventListener("keydown", onKey, true);
      scrim.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
    } catch (error) {
      console.error("[map-load] menu recovery failed:", error);
      status.textContent = text("菜单恢复失败，可保存诊断后重试。", "Could not restore the menu. Save the details and try again.");
      returning = false;
      back.setDisabled(false);
    }
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault(); event.stopImmediatePropagation();
      void leave();
    } else if (event.key === "Tab") {
      const controls = [...panel.querySelectorAll<HTMLElement>("button:not(:disabled), summary, textarea")]
        .filter(element => element.getClientRects().length > 0);
      if (!controls.length) return;
      const next = event.shiftKey ? controls.at(-1)! : controls[0];
      if (!panel.contains(document.activeElement) || document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) {
        event.preventDefault(); next.focus();
      }
      event.stopImmediatePropagation();
    }
  };
  actions.append(back.root, copy.root);
  // Android WebView does not download blob links; copying also works in its app sandbox.
  if (!isAndroidApp()) actions.append(download.root);
  panel.append(title, map, stage, reason, details, actions, status);
  scrim.append(panel);
  document.body.append(scrim);
  window.addEventListener("keydown", onKey, true);
  back.button.focus();
}
