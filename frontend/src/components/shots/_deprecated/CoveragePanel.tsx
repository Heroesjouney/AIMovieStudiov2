"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  type ShotResponse, createShot, generateShotFrame, listShots, fetchScenes,
} from "@/lib/api";
import {
  LayoutGrid, Loader2, ChevronDown, ChevronRight, ZoomIn, Orbit, Zap,
} from "lucide-react";
import { useStudioStore } from "@/lib/store";

interface CoveragePanelProps {
  shot: ShotResponse;
  projectId: string;
  onRefresh: () => Promise<void>;
}

interface RefCamera {
  h: number;
  v: number;
  zoom: number;
  basePrompt: string;
  masterName: string;
  width: number;
  height: number;
  hasMaster: boolean;
  masterFrame: string | null;
}

const AZIMUTH_PRESETS = [
  { deg: 45, label: "3/4 Right" },
  { deg: 90, label: "Side Right" },
  { deg: 135, label: "Back-Right" },
  { deg: 180, label: "Back" },
  { deg: 225, label: "Back-Left" },
  { deg: 270, label: "Side Left" },
  { deg: 315, label: "3/4 Left" },
];

export function CoveragePanel({ shot, projectId, onRefresh }: CoveragePanelProps) {
  const [show, setShow] = useState(false);
  const [ref, setRef] = useState<RefCamera | null>(null);
  const [selectedAzimuths, setSelectedAzimuths] = useState<number[]>([]);
  const [actionText, setActionText] = useState("");
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [composition, setComposition] = useState<"center" | "left_third" | "right_third">("center");
  const [lensMm, setLensMm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submissionRef = useRef(false);

  // Resolve the scene master: the shot whose frame IS the establishing frame.
  // The backend routing anchors all coverage to that master regardless of which
  // shot this panel sits on, so the reference camera must come from there.
  useEffect(() => {
    if (!show || ref) return;
    (async () => {
      try {
        let master: ShotResponse | undefined;
        if (shot.scene_id) {
          const [scenes, shots] = await Promise.all([
            fetchScenes(projectId),
            listShots(projectId, shot.scene_id ?? undefined),
          ]);
          const scene = scenes.find((s) => s.id === shot.scene_id);
          if (scene?.establishing_frame_path) {
            master = shots.find((s) => s.frame_image_path === scene.establishing_frame_path);
          }
        }
        const source = master || shot;
        const params = source.generation_recipe?.params || {};
        setRef({
          h: params.horizontal_angle ?? 0,
          v: params.vertical_angle ?? 0,
          zoom: params.zoom ?? 1,
          basePrompt: params.user_prompt || params.prompt_override || source.description || shot.description || "",
          masterName: source.name || shot.name,
          width: params.width || 1344,
          height: params.height || 768,
          hasMaster: Boolean(master),
          masterFrame: source.frame_image_path || null,
        });
      } catch {
        setRef({
          h: 0, v: 0, zoom: 1,
          basePrompt: shot.description || "",
          masterName: shot.name, width: 1344, height: 768, hasMaster: false,
          masterFrame: shot.frame_image_path || null,
        });
      }
    })();
  }, [show, ref, shot, projectId]);

  const fireShot = useCallback(async (
    name: string, shotType: string, prompt: string,
    h: number, v: number, zoom: number,
    focus?: { x: number; y: number } | null,
  ) => {
    if (!ref) return;
    const child = await createShot(projectId, name, prompt, shot.scene_id ?? undefined, shotType);
    const extraParams: Record<string, unknown> = {};
    if (focus) { extraParams.focus_x = focus.x; extraParams.focus_y = focus.y; }
    if (composition !== "center") extraParams.composition = composition;
    if (lensMm) extraParams.lens_mm = lensMm;
    const extra = Object.keys(extraParams).length ? extraParams : undefined;
    const resp = await generateShotFrame(
      child.id, prompt, "auto",
      undefined, ref.width, ref.height, undefined, undefined,
      undefined, undefined, undefined,
      h, v, zoom, undefined, extra,
    );
    if (resp.status === "failed") {
      throw new Error(resp.error_message || `Generation failed for ${name}`);
    }
    useStudioStore.getState().addActiveFrameJob({
      job_id: resp.job_id,
      model_id: resp.resolved_model_id || "qwen_image_edit",
      shot_id: child.id,
      on_complete: "refresh_shots",
    });
  }, [ref, projectId, shot.scene_id, composition, lensMm]);

  const guard = (fn: () => Promise<void>) => async () => {
    if (submissionRef.current || busy || !ref) return;
    submissionRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      submissionRef.current = false;
      setBusy(false);
      setStatus(null);
    }
  };

  // Punch-in ladder: same azimuth/elevation as the master, purely tighter.
  // The backend routes these to crop+img2img automatically (dh=0, zoom-in).
  const buildLadder = guard(async () => {
    if (!ref) return;
    const mediumZoom = Math.min(ref.zoom + 2.5, 9.5);
    const closeZoom = Math.min(ref.zoom + 5, 9.5);
    setStatus("Creating medium shot...");
    await fireShot(`${ref.masterName} — Medium`, "medium", ref.basePrompt, ref.h, ref.v, mediumZoom, focusPoint);
    setStatus("Creating close-up...");
    await fireShot(`${ref.masterName} — Close-Up`, "close_up", ref.basePrompt, ref.h, ref.v, closeZoom, focusPoint);
  });

  // Orbit coverage: azimuth change at master framing — angles LoRA path.
  const buildOrbits = guard(async () => {
    if (!ref) return;
    for (const deg of selectedAzimuths) {
      const preset = AZIMUTH_PRESETS.find((p) => p.deg === deg);
      setStatus(`Creating ${preset?.label || deg + "°"}...`);
      await fireShot(`${ref.masterName} — ${preset?.label}`, "medium", ref.basePrompt, deg, ref.v, ref.zoom);
    }
    setSelectedAzimuths([]);
  });

  // Action beat: same camera, new action — chaining path triggers on verbs.
  const buildAction = guard(async () => {
    if (!ref || !actionText.trim()) return;
    setStatus("Creating action beat...");
    const prompt = `${ref.basePrompt}. ${actionText.trim()}`;
    await fireShot(`${ref.masterName} — Action`, "medium", prompt, ref.h, ref.v, ref.zoom);
    setActionText("");
  });

  const toggleAzimuth = (deg: number) =>
    setSelectedAzimuths((p) => p.includes(deg) ? p.filter((x) => x !== deg) : [...p, deg]);

  // Angles within 30° of the master azimuth are degenerate (same-direction
  // re-render — the composite trap). Punch-ins handle that territory instead.
  const masterAzimuth = ref?.h ?? 0;
  const usableAzimuths = AZIMUTH_PRESETS.filter((p) => {
    const dh = Math.abs(((p.deg - masterAzimuth + 180) % 360) - 180);
    return dh >= 30;
  });

  return (
    <div className="p-3 bg-studio-panel rounded-lg border border-studio-border">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-semibold flex items-center gap-1.5">
          <LayoutGrid className="w-3.5 h-3.5 text-studio-accent" /> Scene Coverage
        </h3>
        <button onClick={() => setShow(!show)} className="p-1 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors">
          {show ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      </div>

      {show && (
        <div className="animate-fade-in space-y-3">
          {!ref && <p className="text-[10px] text-studio-muted">Loading scene master...</p>}
          {ref && (
            <>
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <ZoomIn className="w-3 h-3 text-emerald-400" />
                  <span className="text-[10px] font-semibold text-studio-text">Punch-In Ladder</span>
                  <span className="text-[8px] text-emerald-400/80">exact crop — fast, perfect consistency</span>
                </div>
                {ref.masterFrame && (
                  <div className="mb-1.5">
                    <div
                      className="rounded overflow-hidden border border-studio-border relative cursor-crosshair w-40"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setFocusPoint({
                          x: (e.clientX - rect.left) / rect.width,
                          y: (e.clientY - rect.top) / rect.height,
                        });
                      }}
                      title="Click to set punch-in focus point"
                    >
                      <img src={ref.masterFrame} alt="Master" className="w-full h-14 object-cover" />
                      {focusPoint && (
                        <div
                          className="absolute w-3 h-3 border-2 border-emerald-400 rounded-full pointer-events-none"
                          style={{
                            left: `calc(${focusPoint.x * 100}% - 6px)`,
                            top: `calc(${focusPoint.y * 100}% - 6px)`,
                          }}
                        />
                      )}
                    </div>
                    <p className="text-[8px] text-studio-muted mt-0.5">
                      {focusPoint ? "Focus set — punch-ins aim here" : "Auto-aim finds the subject — click to override"}
                    </p>
                  </div>
                )}
                <div className="flex items-center gap-2 mb-1.5">
                  <div className="flex rounded-lg overflow-hidden border border-studio-border" title="Composition — where the subject lands in frame">
                    {([["left_third", "◧ Left"], ["center", "◼ Center"], ["right_third", "◨ Right"]] as const).map(([val, label]) => (
                      <button key={val} onClick={() => setComposition(val)} disabled={busy}
                        className={`px-2 py-1 text-[9px] transition-all disabled:opacity-40 ${
                          composition === val ? "bg-emerald-600/30 text-emerald-300" : "text-studio-muted hover:bg-studio-panelHover"
                        }`}>{label}</button>
                    ))}
                  </div>
                  <select value={lensMm ?? ""} onChange={(e) => setLensMm(e.target.value ? Number(e.target.value) : null)} disabled={busy}
                    className="bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[9px] text-studio-text focus:border-studio-accent focus:outline-none disabled:opacity-40"
                    title="Lens character — drives depth of field and bokeh">
                    <option value="">Lens: auto</option>
                    <option value="35">35mm deep</option>
                    <option value="50">50mm natural</option>
                    <option value="85">85mm shallow</option>
                    <option value="100">100mm bokeh</option>
                  </select>
                </div>
                <button onClick={buildLadder} disabled={busy}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[10px] font-medium rounded-lg transition-all">
                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ZoomIn className="w-3 h-3" />}
                  Build Medium + Close-Up
                </button>
              </div>

              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <Orbit className="w-3 h-3 text-amber-400" />
                  <span className="text-[10px] font-semibold text-studio-text">Orbit Coverage</span>
                  <span className="text-[8px] text-amber-400/80">re-rendered rotation — angles LoRA</span>
                </div>
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {usableAzimuths.map((p) => (
                    <button key={p.deg} onClick={() => toggleAzimuth(p.deg)} disabled={busy}
                      className={`px-2 py-1 text-[10px] rounded-lg border transition-all disabled:opacity-40 ${
                        selectedAzimuths.includes(p.deg)
                          ? "border-studio-accent bg-studio-accent/15 text-studio-accent"
                          : "border-studio-border hover:border-studio-accent/40 text-studio-muted"
                      }`}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <button onClick={buildOrbits} disabled={busy || selectedAzimuths.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 text-white text-[10px] font-medium rounded-lg transition-all">
                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Orbit className="w-3 h-3" />}
                  Generate {selectedAzimuths.length} Angle{selectedAzimuths.length !== 1 ? "s" : ""}
                </button>
              </div>

              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <Zap className="w-3 h-3 text-cyan-400" />
                  <span className="text-[10px] font-semibold text-studio-text">Action Beat</span>
                  <span className="text-[8px] text-cyan-400/80">same camera — action progresses</span>
                </div>
                <div className="flex gap-1.5">
                  <input value={actionText} onChange={(e) => setActionText(e.target.value)}
                    className="flex-1 bg-studio-bg border border-studio-border rounded-lg p-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
                    placeholder="e.g. he stands up and walks to the window" />
                  <button onClick={buildAction} disabled={busy || !actionText.trim()}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 text-white text-[10px] font-medium rounded-lg transition-all">
                    <Zap className="w-3 h-3" /> Go
                  </button>
                </div>
              </div>

              {status && busy && <p className="text-[10px] text-studio-muted">{status}</p>}
              {error && <p className="text-[10px] text-studio-danger bg-studio-danger/10 p-1.5 rounded">{error}</p>}
            </>
          )}
        </div>
      )}

      {!show && <p className="text-[10px] text-studio-muted">Build coverage from the scene master: punch-in zooms, orbit angles, action beats.</p>}
    </div>
  );
}
