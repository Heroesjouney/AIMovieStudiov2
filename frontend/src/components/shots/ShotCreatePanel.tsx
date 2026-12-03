"use client";

import { useState, useRef, useEffect } from "react";
import { useStudioStore } from "@/lib/store";
import {
  fetchShots, createShot, deleteShot, reorderShots,
  generateShotFrame, checkShotFrameStatus, updateShot,
  fetchScenes, saveImageFromUrl,
  type ShotResponse, type GenerationResponse,
} from "@/lib/api";
import {
  Plus, Trash2, Clapperboard, GripVertical, Camera, Layers, Sparkles,
  Loader2, X, RefreshCw, ChevronDown, ChevronRight, Link2, Dices,
} from "lucide-react";
import { CameraAngleWidget, type PreviousShotAngle } from "./CameraAngleWidget";
import { ShotTypeLibrary } from "./ShotTypeLibrary";
import { AssetPicker } from "../shared/AssetPicker";
import { ShotFrameLinker } from "../shared/ShotFrameLinker";
import { LoRASelector, type LoRASelection } from "../shared/LoRASelector";
import { CheckpointOverride } from "../shared/CheckpointOverride";
import { MegapixelsControl } from "../shared/MegapixelsControl";
import { useGenerationPolling } from "@/lib/useGenerationPolling";
import {
  wouldCrossLine, suggestReverse,
} from "@/lib/cinematicPresets";

const SHOT_TYPES = [
  { value: "wide", label: "Wide Shot", prompt: "wide shot" },
  { value: "medium", label: "Medium Shot", prompt: "medium shot" },
  { value: "close_up", label: "Close Up", prompt: "close-up shot" },
  { value: "over_the_shoulder", label: "Over Shoulder", prompt: "over-the-shoulder shot" },
  { value: "establishing", label: "Establishing", prompt: "wide establishing shot" },
  { value: "insert", label: "Insert", prompt: "insert shot, extreme close-up" },
  { value: "pov", label: "POV", prompt: "point of view shot" },
  { value: "two_shot", label: "Two Shot", prompt: "two shot" },
];

const STYLE_OPTIONS = [
  { value: "", label: "Style: Auto" },
  { value: "photorealistic, cinematic, realistic photography, natural lighting, film grain", label: "Style: Realistic" },
  { value: "cinematic film still, dramatic lighting, movie production quality, 35mm film", label: "Style: Cinematic" },
  { value: "cartoon style, animated, clean lines, vibrant colors, flat shading", label: "Style: Cartoon" },
  { value: "anime style, cel shading, detailed illustration, studio quality", label: "Style: Anime" },
  { value: "oil painting, painterly brushstrokes, classical art style, rich textures", label: "Style: Oil Painting" },
  { value: "digital painting, concept art style, detailed environment art", label: "Style: Concept Art" },
];

const ASPECT_RATIOS = [
  { value: "16:9", label: "16:9", width: 1344, height: 768 },
  { value: "2.39:1", label: "2.39:1", width: 1344, height: 562 },
  { value: "2:1", label: "2:1", width: 1344, height: 672 },
  { value: "1.85:1", label: "1.85:1", width: 1344, height: 726 },
  { value: "4:3", label: "4:3", width: 1024, height: 768 },
  { value: "1:1", label: "1:1", width: 1024, height: 1024 },
  { value: "9:16", label: "9:16", width: 768, height: 1344 },
];

interface ShotCreatePanelProps {
  projectId: string;
  anchorShot?: ShotResponse | null;
  selectedSceneId: string | null;
  isFirstShotInScene: boolean;
  sceneRecipeCount: number;
  referenceFrameUrl?: string;
  widgetPreviousShots: PreviousShotAngle[];
  actionAxisAngle?: number;
  lastShotAngle: number | null;
  sortedShots: ShotResponse[];
  assets: any[];
  sceneRecipeAssetIds: Set<string>;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

export function ShotCreatePanel({
  anchorShot,
  projectId, selectedSceneId, isFirstShotInScene, sceneRecipeCount,
  referenceFrameUrl, widgetPreviousShots, actionAxisAngle, lastShotAngle,
  sortedShots, assets, sceneRecipeAssetIds, onClose, onRefresh,
}: ShotCreatePanelProps) {
  const { imageDrivers } = useStudioStore();

  const [newPrompt, setNewPrompt] = useState("");
  // Style + aspect are scene DNA — set once in the scene recipe, read here.
  // No per-shot controls: the master inherits the scene, coverage inherits the master.
  const scenes = useStudioStore((s) => s.scenes);
  const sceneDna = (scenes.find((s) => s.id === selectedSceneId)?.defaults || {}) as any;
  const artStyle: string = sceneDna.art_style || "";
  const aspectRatio: string = sceneDna.aspect_ratio || "16:9";
  const [camHorizontal, setCamHorizontal] = useState(0);
  const [camVertical, setCamVertical] = useState(0);
  const [camZoom, setCamZoom] = useState(5);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [newShotAssets, setNewShotAssets] = useState<any[]>([]);
  const [showAssetPicker, setShowAssetPicker] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [linkedImagePaths, setLinkedImagePaths] = useState<string[]>([]);
  const [showImageLinker, setShowImageLinker] = useState(false);
  const [advNegativePrompt, setAdvNegativePrompt] = useState("");
  const [advSeed, setAdvSeed] = useState("");
  const [advDenoise, setAdvDenoise] = useState("");
  const [advCfg, setAdvCfg] = useState("");
  const [advSteps, setAdvSteps] = useState("");
  const [loras, setLoras] = useState<LoRASelection[]>([]);
  const [checkpointOverride, setCheckpointOverride] = useState("");
  const [userMegapixels, setUserMegapixels] = useState<number | null>(null);

  const [masterCandidates, setMasterCandidates] = useState<string[] | null>(null);
  const [lensMm, setLensMm] = useState<number | null>(null);
  type SubjectDot = { id: string; name: string; x: number; y: number; color: string; touched: boolean };
  const [subjectDots, setSubjectDots] = useState<SubjectDot[]>([]);
  const [activeDotId, setActiveDotId] = useState<string | null>(null);
  const [masterShotId, setMasterShotId] = useState<string | null>(null);

  // Composition subjects: one dot per scene character (max 3), generic subject
  // fallback when the scene has no character assets. Dots default to an evenly
  // spread arrangement; only user-touched dots compile into placement intent —
  // untouched dots are possibilities, not instructions.
  const DOT_COLORS = ["#34d399", "#fbbf24", "#22d3ee"];
  const sceneCharacters = assets
    .filter((a) => a.type === "character" && (sceneRecipeAssetIds.has(a.id) || newShotAssets.some((na) => na.asset_id === a.id)))
    .slice(0, 3);
  const defaultDots = (): SubjectDot[] => {
    const names = sceneCharacters.length > 0 ? sceneCharacters.map((c) => c.name) : ["subject"];
    const xs = names.length === 1 ? [0.5] : names.length === 2 ? [0.38, 0.62] : [0.3, 0.5, 0.7];
    return names.map((name, i) => ({
      id: `dot-${i}`,
      name,
      x: xs[i],
      y: 0.5,
      color: DOT_COLORS[i % DOT_COLORS.length],
      touched: false,
    }));
  };
  const compositionDots = subjectDots.length > 0 ? subjectDots : defaultDots();
  const moveDot = (id: string, x: number, y: number) => {
    const base = subjectDots.length > 0 ? subjectDots : defaultDots();
    setSubjectDots(base.map((d) => (d.id === id ? { ...d, x, y, touched: true } : d)));
    setActiveDotId(id);
  };

  const [pickingMaster, setPickingMaster] = useState(false);
  const poll = useGenerationPolling();
  const submissionRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const busy = submitting || poll.isRunning;

  // Coverage shots inherit the master's canvas — mixing aspects within a scene
  // breaks punch-in geometry (crop shaped for one aspect stretched into another).
  const sceneMasterShot = sortedShots.find((sh) => sh.frame_image_path && (sh.shot_type === "establishing" || sh.shot_type === "wide"));
  // Derive-from-any-shot: when an anchor is set, IT is the reference frame —
  // preview geometry, crop baseline and backend routing all follow it.
  const anchorSource = anchorShot?.frame_image_path ? anchorShot : sceneMasterShot;
  const effectiveRefUrl = anchorShot?.frame_image_path || referenceFrameUrl;
  const masterW = anchorSource?.generation_recipe?.params?.width;
  const masterH = anchorSource?.generation_recipe?.params?.height;

  const availableAssets = assets.filter((a) => a.primary_image && !newShotAssets.some((na) => na.asset_id === a.id) && !sceneRecipeAssetIds.has(a.id));
  const extraAssetCount = newShotAssets.filter((a) => !sceneRecipeAssetIds.has(a.asset_id)).length;
  const crossesLine = lastShotAngle !== null && wouldCrossLine(lastShotAngle, camHorizontal);

  const handleCreateAndGenerate = async () => {
    if (submissionRef.current || busy || (isFirstShotInScene && !newPrompt.trim())) return;
    submissionRef.current = true;
    setSubmitting(true);
    const wasFirstShot = isFirstShotInScene;

    poll.setStatus("Creating shot...");

    try {
      const shotName = wasFirstShot
        ? newPrompt.slice(0, 40) + (newPrompt.length > 40 ? "..." : "")
        : `Camera: H${camHorizontal}° V${camVertical}° Z${camZoom.toFixed(1)}`;
      const effectiveShotType = wasFirstShot ? "establishing" : "subsequent";
      const shot = await createShot(projectId, shotName, newPrompt || "", selectedSceneId || undefined, effectiveShotType);
      await onRefresh();

      if (newShotAssets.length > 0) {
        // Merge extra assets with the auto-bound recipe assets.
        // createShot already bound the recipe assets; newShotAssets contains
        // only extras the user picked. Avoid duplicates by asset_id.
        const existingIds = new Set((shot.assets || []).map((a: any) => a.asset_id));
        const mergedAssets = [
          ...(shot.assets || []),
          ...newShotAssets.filter((a) => !existingIds.has(a.asset_id)),
        ];
        await updateShot(projectId, shot.id, { assets: mergedAssets });
      }

      const shotTypeData = SHOT_TYPES.find((t) => t.value === effectiveShotType);
      const shotTypePrompt = shotTypeData?.prompt || "";
      let fullPrompt: string;
      if (wasFirstShot) {
        const cinematicParts = [shotTypePrompt];
        if (artStyle) cinematicParts.push(artStyle);
        const cinematicPrefix = cinematicParts.filter(Boolean).join(", ");
        fullPrompt = `${cinematicPrefix}. ${newPrompt}`;
      } else {
        fullPrompt = newPrompt;
      }

      const aspectData = ASPECT_RATIOS.find((a) => a.value === aspectRatio) || ASPECT_RATIOS[0];
      const outW = (!wasFirstShot && masterW) ? masterW : aspectData.width;
      const outH = (!wasFirstShot && masterH) ? masterH : aspectData.height;

      const extraParams: Record<string, any> = {};
      if (wasFirstShot && artStyle) extraParams.art_style = artStyle;
      if (loras.length > 0) extraParams.loras = loras;
      if (checkpointOverride) extraParams.checkpoint_override = checkpointOverride;
      if (userMegapixels !== null) extraParams.megapixels = userMegapixels;
      if (!wasFirstShot) {
        {
          const touched = compositionDots.filter((d) => d.touched);
          if (touched.length > 0) {
            extraParams.subjects = touched.map((d) => ({ name: d.name, x: d.x, y: d.y }));
          }
        }
        if (lensMm) extraParams.lens_mm = lensMm;
        if (anchorShot?.frame_image_path) extraParams.anchor_frame = anchorShot.frame_image_path;
      }

      // MASTER CANDIDATES: the master is the visual truth for the entire scene —
      // punch-ins crop it, orbits reference it, continuity chains from it. One
      // render is a lottery; three seeds is a choice. Fire 3 jobs, pick the best.
      if (wasFirstShot) {
        const baseSeed = advSeed ? parseInt(advSeed) : Math.floor(Math.random() * 2 ** 31);
        poll.setStatus("Rendering 3 master candidates...");
        const jobs: GenerationResponse[] = [];
        for (let i = 0; i < 3; i++) {
          const r = await generateShotFrame(
            shot.id, fullPrompt, "auto",
            advNegativePrompt || undefined,
            outW, outH,
            baseSeed + i,
            linkedImagePaths.length > 0 ? linkedImagePaths : undefined,
            advDenoise ? parseFloat(advDenoise) : undefined,
            advCfg ? parseFloat(advCfg) : undefined,
            advSteps ? parseInt(advSteps) : undefined,
            0, 0, 1.0, undefined,
            Object.keys(extraParams).length > 0 ? extraParams : undefined,
          );
          if (r.status === "failed") {
            poll.setError(r.error_message || "Generation failed");
            return;
          }
          jobs.push(r);
        }
        useStudioStore.getState().addActiveFrameJob({
          job_id: jobs[0].job_id,
          model_id: jobs[0].resolved_model_id || "qwen_image_edit",
          shot_id: shot.id,
          on_complete: "refresh_shots",
        });
        const results: string[] = [];
        const finished = new Set<string>();
        const model = jobs[0].resolved_model_id || "qwen_image_edit";
        poll.startPolling(
          async () => {
            for (const j of jobs) {
              if (finished.has(j.job_id)) continue;
              const st = await checkShotFrameStatus(j.job_id, j.resolved_model_id || model);
              if (st.status === "completed" || st.status === "failed") {
                finished.add(j.job_id);
                if (st.image_urls?.[0]) results.push(st.image_urls[0]);
              }
            }
            if (finished.size < jobs.length) return { status: "processing", image_urls: [] };
            return results.length > 0
              ? { status: "completed", image_urls: [] }
              : { status: "failed", image_urls: [], error_message: "All master candidates failed" };
          },
          async () => {
            setMasterShotId(shot.id);
            setMasterCandidates(results);
          },
          { intervalMs: 3000, jobId: jobs[0].job_id }
        );
        return;
      }

      const resp = await generateShotFrame(
        shot.id, fullPrompt, "auto",
        advNegativePrompt || undefined,
        outW, outH,
        advSeed ? parseInt(advSeed) : undefined,
        linkedImagePaths.length > 0 ? linkedImagePaths : undefined,
        advDenoise ? parseFloat(advDenoise) : undefined,
        advCfg ? parseFloat(advCfg) : undefined,
        advSteps ? parseInt(advSteps) : undefined,
        wasFirstShot ? 0 : camHorizontal,
        wasFirstShot ? 0 : camVertical,
        wasFirstShot ? 1.0 : camZoom,
        wasFirstShot ? undefined : (selectedPresetId || undefined),
        Object.keys(extraParams).length > 0 ? extraParams : undefined,
      );

      if (resp.status === "failed") {
        poll.setError(resp.error_message || "Generation failed");
        return;
      }

      useStudioStore.getState().addActiveFrameJob({
        job_id: resp.job_id,
        model_id: resp.resolved_model_id || "qwen_image_edit",
        shot_id: shot.id,
        on_complete: "refresh_shots",
      });

      poll.startPolling(
        () => checkShotFrameStatus(resp.job_id, resp.resolved_model_id || "qwen_image_edit"),
        async (st) => {
          const remoteFramePath = st.image_urls?.[0] || "";
          // Save the generated image to the vault so it appears in the library
          let framePath = remoteFramePath;
          if (remoteFramePath) {
            try {
              const saved = await saveImageFromUrl(projectId, remoteFramePath);
              framePath = saved.image_url;
            } catch (e) {
              console.error("Failed to save generated image to vault:", e);
            }
          }
          await updateShot(projectId, shot.id, {
            frame_image_path: framePath,
            status: "frame_generated",
          });
          setNewPrompt("");
          setNewShotAssets([]);
          setLinkedImagePaths([]);
          setShowImageLinker(false);
          setCamHorizontal(0); setCamVertical(0); setCamZoom(5); setSelectedPresetId(null);
          useStudioStore.getState().setSelectedShotId(shot.id);
          useStudioStore.getState().setActiveInspector("shot");
          await onRefresh();
          onClose();
        },
        { intervalMs: 3000, jobId: resp.job_id }
      );
    } catch (err) {
      poll.setError(err instanceof Error ? err.message : "Failed");
    } finally {
      submissionRef.current = false;
      setSubmitting(false);
    }
  };

  const handlePickMaster = async (url: string) => {
    if (!masterShotId || pickingMaster) return;
    setPickingMaster(true);
    poll.setError(null);
    try {
      let framePath = url;
      try {
        const saved = await saveImageFromUrl(projectId, url);
        framePath = saved.image_url;
      } catch (e) {
        console.error("Failed to save master to vault:", e);
      }
      await updateShot(projectId, masterShotId, {
        frame_image_path: framePath,
        status: "frame_generated",
      });
      setMasterCandidates(null);
      setNewPrompt("");
      useStudioStore.getState().setSelectedShotId(masterShotId);
      useStudioStore.getState().setActiveInspector("shot");
      await onRefresh();
      onClose();
    } catch (e) {
      poll.setError(e instanceof Error ? e.message : "Failed to set master");
    } finally {
      setPickingMaster(false);
    }
  };

  // Ctrl+Enter to generate — use ref to avoid stale closure
  const createRef = useRef(handleCreateAndGenerate);
  createRef.current = handleCreateAndGenerate;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.target instanceof Node) || !panelRef.current?.contains(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !busy && (newPrompt.trim() || !isFirstShotInScene)) {
        e.preventDefault();
        createRef.current();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [busy, newPrompt, isFirstShotInScene]);

  const handleClose = () => {
    poll.reset();
    setNewPrompt("");
    setNewShotAssets([]);
    setCamHorizontal(0); setCamVertical(0); setCamZoom(5); setSelectedPresetId(null);
    setLinkedImagePaths([]);
    setShowImageLinker(false);
    setShowAdvanced(false);
    setShowAssetPicker(false);
    onClose();
  };


  return (
    <div ref={panelRef} className="mb-4 p-4 bg-studio-panel rounded-xl border border-studio-border animate-fade-in">
      <div className="flex items-center justify-between mb-2">
        <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider">
          {(isFirstShotInScene || busy) ? "New Shot Prompt" : anchorShot?.frame_image_path ? "Derive from Shot" : "Camera Position"}
        </label>
        {anchorShot?.frame_image_path && (
          <span className="text-[8px] px-1.5 py-0.5 rounded bg-emerald-600/20 text-emerald-300 font-semibold">anchored to selected frame</span>
        )}
        <div className="flex items-center gap-2">
          {busy && (
            <span className="text-[10px] text-studio-muted/70 tabular-nums">{poll.elapsedDisplay}</span>
          )}
          <button onClick={handleClose} className="p-1 rounded-lg hover:bg-studio-panelHover text-studio-muted transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {masterCandidates && (
        <div className="mb-3 animate-fade-in">
          <p className="text-[10px] font-semibold text-amber-400 uppercase tracking-wider mb-1">
            Pick the master — this frame anchors all coverage in the scene
          </p>
          <div className="grid grid-cols-3 gap-2">
            {masterCandidates.map((url, i) => (
              <button key={i} onClick={() => handlePickMaster(url)} disabled={pickingMaster}
                className="group relative rounded-lg overflow-hidden border-2 border-studio-border hover:border-amber-400 focus:border-amber-400 transition-all disabled:opacity-50">
                <img src={url} alt={`Candidate ${i + 1}`} className="w-full h-full object-cover" />
                <span className="absolute inset-0 bg-amber-400/0 group-hover:bg-amber-400/10 transition-colors" />
                <span className="absolute bottom-1 right-1 text-[9px] font-bold text-white/80 bg-black/50 px-1 rounded">
                  {i + 1}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between mt-1.5">
            <p className="text-[9px] text-studio-muted">Click the best frame — consistency of the whole scene depends on it.</p>
            <button onClick={() => setMasterCandidates(null)} disabled={pickingMaster}
              className="text-[9px] text-studio-muted hover:text-studio-accent disabled:opacity-40">
              Discard &amp; retry
            </button>
          </div>
          {pickingMaster && <p className="text-[10px] text-studio-muted mt-1 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Setting master...</p>}
        </div>
      )}

      {!masterCandidates && (isFirstShotInScene || (busy && !useStudioStore.getState().selectedShotId)) && (
        <textarea
          value={newPrompt}
          onChange={(e) => setNewPrompt(e.target.value)}
          placeholder="Describe the scene... (e.g. 'Circus tent at dusk, characters facing off')"
          rows={3}
          autoFocus
          className="w-full bg-studio-bg border border-studio-border rounded-lg p-2.5 text-xs focus:border-studio-accent focus:ring-2 focus:ring-studio-accent/20 focus:outline-none resize-none"
        />
      )}

      {/* Cinematic quick-select options */}
      <div className="flex items-center gap-2 mt-2 flex-wrap">
        <Camera className="w-3 h-3 text-studio-muted shrink-0" />
        {(isFirstShotInScene || busy) && (
          <select
            value="establishing"
            disabled
            className="bg-studio-bg border border-studio-border rounded-lg px-2 py-1 text-[10px] focus:border-studio-accent focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <option value="establishing">Establishing</option>
          </select>
        )}
        {(isFirstShotInScene || busy) && (
          <span className="text-[9px] text-studio-muted italic">scene DNA: {aspectRatio}{artStyle ? " · styled" : ""}</span>
        )}
        {isFirstShotInScene && !busy && (
          <span className="text-[10px] text-studio-accent font-medium">
            First shot — auto establishing
          </span>
        )}
        {!isFirstShotInScene && !busy && (
          <div className="w-full mt-2 flex flex-col gap-2">
            {/* 180° rule warning */}
            {crossesLine && (
              <div className="flex items-center gap-2 px-2.5 py-1.5 bg-yellow-500/10 border border-yellow-500/30 rounded-lg">
                <span className="text-[10px] text-yellow-400 font-medium">
                  ⚠ 180° Rule: Camera crossed the line
                </span>
                <button
                  onClick={() => {
                    if (lastShotAngle !== null) {
                      setCamHorizontal(suggestReverse(lastShotAngle));
                    }
                  }}
                  className="ml-auto text-[9px] px-2 py-0.5 rounded bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-400 transition-colors"
                >
                  Fix: Reverse Angle
                </button>
              </div>
            )}

            {/* Action prompt */}
            <textarea
              value={newPrompt}
              onChange={(e) => setNewPrompt(e.target.value)}
              placeholder="Action prompt... (e.g. 'knight draws sword') — leave empty for camera-only"
              rows={2}
              className="w-full bg-studio-bg border border-studio-border rounded-lg p-2 text-xs focus:border-studio-accent focus:ring-2 focus:ring-studio-accent/20 focus:outline-none resize-none"
            />

            {/* 3D Widget + controls */}
            <div className="flex gap-2">
              {/* Live composition preview — the crop IS the frame, see it before committing */}
              {effectiveRefUrl && (
                <div className="shrink-0 flex flex-col gap-1" style={{ width: 384 }}>
                  {/* Passive anchor reference — what the coverage re-renders from */}
                  <div
                    className="rounded-lg overflow-hidden border border-studio-border relative bg-black"
                    style={{ aspectRatio: masterW && masterH ? `${masterW} / ${masterH}` : "16 / 9" }}
                  >
                    <img src={effectiveRefUrl} alt="Anchor" className="absolute inset-0 w-full h-full object-contain" />
                    <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded text-[8px] font-bold bg-black/70 text-white/80 pointer-events-none">
                      ANCHOR — coverage re-renders from this frame
                    </div>
                  </div>

                  {/* Composition frame — abstract output space. The dot is where the
                      subject lands in YOUR frame; language steers the render roughly,
                      the post-render precision crop nails it exactly. */}
                  <div
                    className="rounded-lg overflow-hidden border border-emerald-500/40 relative cursor-crosshair bg-zinc-900"
                    style={{ aspectRatio: masterW && masterH ? `${masterW} / ${masterH}` : "16 / 9" }}
                    title="Drag a dot to place that character in your frame"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const box = e.currentTarget.getBoundingClientRect();
                      const pos = (ev: { clientX: number; clientY: number }) => ({
                        x: Math.min(Math.max((ev.clientX - box.left) / box.width, 0), 1),
                        y: Math.min(Math.max((ev.clientY - box.top) / box.height, 0), 1),
                      });
                      // Nearest dot wins the drag — clicking a dot grabs it,
                      // clicking empty space moves whichever dot is closest.
                      const start = pos(e);
                      const nearest = compositionDots.reduce((best, d) => {
                        const dist = Math.hypot(d.x - start.x, d.y - start.y);
                        return !best || dist < best.dist ? { id: d.id, dist } : best;
                      }, null as { id: string; dist: number } | null);
                      if (!nearest) return;
                      moveDot(nearest.id, start.x, start.y);
                      const move = (ev: MouseEvent) => {
                        const p2 = pos(ev);
                        moveDot(nearest.id, p2.x, p2.y);
                      };
                      const up = () => {
                        window.removeEventListener("mousemove", move);
                        window.removeEventListener("mouseup", up);
                      };
                      window.addEventListener("mousemove", move);
                      window.addEventListener("mouseup", up);
                    }}
                  >
                    {/* thirds grid */}
                    <div className="absolute inset-0 pointer-events-none opacity-25">
                      <div className="absolute top-0 bottom-0 border-l border-white/80" style={{ left: "33.33%" }} />
                      <div className="absolute top-0 bottom-0 border-l border-white/80" style={{ left: "66.66%" }} />
                      <div className="absolute left-0 right-0 border-t border-white/80" style={{ top: "33.33%" }} />
                      <div className="absolute left-0 right-0 border-t border-white/80" style={{ top: "66.66%" }} />
                    </div>
                    {/* subject dots — one per character, labeled, color-coded */}
                    {compositionDots.map((d) => (
                      <div
                        key={d.id}
                        className="absolute w-5 h-5 rounded-full border-2 flex items-center justify-center pointer-events-none z-10 transition-opacity"
                        style={{
                          left: `calc(${d.x * 100}% - 10px)`,
                          top: `calc(${d.y * 100}% - 10px)`,
                          borderColor: d.color,
                          backgroundColor: `${d.color}44`,
                          boxShadow: d.id === activeDotId ? `0 0 10px ${d.color}` : undefined,
                          opacity: d.touched ? 1 : 0.45,
                        }}
                      >
                        <span className="text-[8px] font-bold text-white drop-shadow">{d.name.charAt(0).toUpperCase()}</span>
                      </div>
                    ))}
                    <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[8px] font-bold bg-black/70 text-emerald-300/90 pointer-events-none">
                      YOUR FRAME — place {compositionDots.length > 1 ? "the subjects" : "the subject"}
                    </div>
                    {compositionDots.some((d) => d.touched) && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setSubjectDots([]); setActiveDotId(null); }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded text-[8px] font-bold bg-emerald-600/90 text-white"
                        title="Return to default arrangement"
                      >
                        reset ×
                      </button>
                    )}
                  </div>
                  <p className="text-[9px] text-studio-muted">
                    {compositionDots.some((d) => d.touched)
                      ? compositionDots.length > 1
                        ? "✓ Ensemble placed — language arranges, precision crop centers the group"
                        : "✓ Composition set — render steers roughly, precision crop nails it"
                      : compositionDots.length > 1
                        ? "Drag a character's dot to place them — untouched dots are possibilities, not instructions"
                        : "Centered by default — click the frame to place the subject off-center"}
                  </p>
                </div>
              )}
              <div className="w-96 h-96 shrink-0">
                <CameraAngleWidget
                  horizontalAngle={camHorizontal}
                  verticalAngle={camVertical}
                  zoom={camZoom}
                  onChange={(h, v, z) => { setCamHorizontal(h); setCamVertical(v); setCamZoom(z); }}
                  referenceImageUrl={effectiveRefUrl || undefined}
                  previousShots={widgetPreviousShots}
                  actionAxisAngle={actionAxisAngle}
                  isPOV={selectedPresetId === "pov"}
                />
              </div>
              <div className="w-52 shrink-0 flex flex-col gap-2 px-3 py-3 bg-studio-bg rounded-lg border border-studio-border overflow-y-auto" style={{ maxHeight: 384 }}>

                <div>
                  <label className="text-[9px] font-semibold text-studio-muted uppercase">Frame Position</label>
                  <div className="grid grid-cols-3 gap-0.5 mt-0.5 w-20" title="Snap subject placement — or click the composition frame for fine control">
                    {[0, 1, 2].map((row) =>
                      [0, 1, 2].map((col) => (
                        <button key={`${row}-${col}`} type="button"
                          onClick={() => {
                            const xf = col === 0 ? 0.333 : col === 2 ? 0.667 : 0.5;
                            const yf = row === 0 ? 0.333 : row === 2 ? 0.667 : 0.5;
                            moveDot(activeDotId || compositionDots[0]?.id || "dot-0", xf, yf);
                          }}
                          className="aspect-square rounded-sm border border-studio-border hover:border-emerald-400 hover:bg-emerald-600/20 transition-all"
                        />
                      ))
                    )}
                  </div>
                  <p className="text-[8px] text-studio-muted mt-0.5">or click the composition frame</p>
                </div>
                <div>
                  <label className="text-[9px] font-semibold text-studio-muted uppercase">Lens</label>
                  <select value={lensMm ?? ""} onChange={(e) => setLensMm(e.target.value ? Number(e.target.value) : null)}
                    className="w-full mt-0.5 bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[9px] text-studio-text focus:border-studio-accent focus:outline-none"
                    title="Lens character — drives depth of field and bokeh">
                    <option value="">Auto (zoom)</option>
                    <option value="35">35mm deep focus</option>
                    <option value="50">50mm natural</option>
                    <option value="85">85mm shallow</option>
                    <option value="100">100mm bokeh</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <label className="text-[9px] font-semibold text-studio-muted uppercase shrink-0 w-8">Horiz</label>
                    <input type="range" min={0} max={360} step={5} value={camHorizontal}
                      onChange={(e) => setCamHorizontal(parseInt(e.target.value))} className="w-16 accent-studio-accent" />
                    <span className="text-[9px] text-studio-muted w-7 text-right tabular-nums">{camHorizontal}°</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="text-[9px] font-semibold text-studio-muted uppercase shrink-0 w-8">Vert</label>
                    <input type="range" min={-30} max={60} step={5} value={camVertical}
                      onChange={(e) => setCamVertical(parseInt(e.target.value))} className="w-16 accent-studio-accent" />
                    <span className="text-[9px] text-studio-muted w-7 text-right tabular-nums">{camVertical}°</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="text-[9px] font-semibold text-studio-muted uppercase shrink-0 w-8">Zoom</label>
                    <input type="range" min={0} max={12} step={0.5} value={camZoom}
                      onChange={(e) => setCamZoom(parseFloat(e.target.value))} className="w-16 accent-studio-accent" />
                    <span className="text-[9px] text-studio-muted w-8 text-right tabular-nums">{camZoom.toFixed(1)}</span>
                  </div>
                </div>
                <div className="mt-1.5 px-2 py-1 bg-studio-bg rounded border border-studio-border/50">
                  <span className="text-[8px] text-studio-accent/80 font-mono leading-tight">
                    {(() => {
                      const h = camHorizontal % 360;
                      const hDir = h < 22.5 || h >= 337.5 ? "front view"
                        : h < 67.5 ? "front-right quarter"
                        : h < 112.5 ? "right side"
                        : h < 157.5 ? "back-right quarter"
                        : h < 202.5 ? "back view"
                        : h < 247.5 ? "back-left quarter"
                        : h < 292.5 ? "left side"
                        : "front-left quarter";
                      const v = camVertical;
                      const vDir = v < -15 ? "low-angle" : v < 15 ? "eye-level" : v < 45 ? "elevated" : "high-angle";
                      const z = camZoom;
                      const dist = z < 1 ? "extreme wide" : z < 2 ? "wide" : z < 4 ? "medium" : z < 7 ? "close-up" : "extreme close-up";
                      let promptText = `<mva> ${hDir} ${vDir} ${dist}`;
                      const hints: string[] = [];
                      if (hDir === "back view") hints.push("character seen from behind");
                      else if (hDir.includes("back-")) hints.push("partial back view, character turned away");
                      if (dist === "extreme close-up") hints.push("tight framing on facial features, eyes and mouth detail");
                      else if (dist === "extreme wide") hints.push("figures small in frame, environment dominates");
                      if (vDir === "high-angle") hints.push("looking down from above, top-down perspective");
                      else if (vDir === "low-angle") hints.push("camera tilted upward, dramatic perspective");
                      if (hints.length > 0) promptText += ` (${hints.join(", ")})`;
                      return promptText;
                    })()}
                  </span>
                </div>
                <div className="border-t border-studio-border pt-2">
                  <ShotTypeLibrary
                    selectedPresetId={selectedPresetId || undefined}
                    onSelect={(p) => {
                      setSelectedPresetId(p.id);
                      setCamHorizontal(p.horizontalAngle);
                      setCamVertical(p.verticalAngle);
                      setCamZoom(p.zoom);
                      setNewPrompt(p.prompt || "");
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
        {sceneRecipeCount > 0 && (
          <span className="flex items-center gap-1 text-[10px] text-studio-muted">
            <Layers className="w-3 h-3" />
            {sceneRecipeCount} recipe
          </span>
        )}
      </div>

      {/* Advanced settings toggle */}
      <button
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="flex items-center gap-1.5 mt-2 px-2 py-1 rounded-lg text-xs text-studio-muted hover:text-studio-accent hover:bg-studio-panelHover border border-studio-border transition-colors"
      >
        {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        Advanced Settings
      </button>
      {showAdvanced && (
        <div className="mt-2 p-3 bg-studio-bg rounded-lg border border-studio-border space-y-2">
          <div>
            <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1">Negative Prompt</label>
            <textarea
              value={advNegativePrompt}
              onChange={(e) => setAdvNegativePrompt(e.target.value)}
              placeholder="e.g. background characters, crowd, extra people..."
              rows={2}
              className="w-full bg-studio-panel border border-studio-border rounded-lg p-2 text-[10px] focus:border-studio-accent focus:outline-none resize-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1">Seed</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  value={advSeed}
                  onChange={(e) => setAdvSeed(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="Random"
                  className="w-full bg-studio-panel border border-studio-border rounded-lg px-2 py-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
                />
                <button
                  onClick={() => setAdvSeed(String(Math.floor(Math.random() * 999999999)))}
                  className="px-1.5 rounded-lg bg-studio-panel border border-studio-border hover:border-studio-accent text-studio-muted hover:text-studio-accent transition-colors"
                  title="Randomize seed"
                >
                  <Dices className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div>
              <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1">Denoise</label>
              <input
                type="number" step="0.05" min="0" max="1"
                value={advDenoise}
                onChange={(e) => setAdvDenoise(e.target.value)}
                placeholder="1.0"
                className="w-full bg-studio-panel border border-studio-border rounded-lg px-2 py-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1">CFG</label>
              <input
                type="number" step="0.5" min="0" max="20"
                value={advCfg}
                onChange={(e) => setAdvCfg(e.target.value)}
                placeholder="Default (1)"
                className="w-full bg-studio-panel border border-studio-border rounded-lg px-2 py-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1">Steps</label>
              <input
                type="number" min="1" max="50"
                value={advSteps}
                onChange={(e) => setAdvSteps(e.target.value)}
                placeholder="Default (4)"
                className="w-full bg-studio-panel border border-studio-border rounded-lg px-2 py-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
              />
            </div>
          </div>
          <p className="text-[9px] text-studio-muted">
            Denoise: 1.0 = new composition, 0.75 = light edit, 0.5 = minimal changes. CFG default 1 (Lightning LoRA). Steps default 4.
          </p>

          {/* LoRAs */}
          {imageDrivers.find((d) => d.driver_id === "qwen_image_edit")?.supports_loras && (
            <div className="mt-3">
              <label className="flex items-center gap-1.5 text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">
                <Layers className="w-3 h-3" />
                LoRAs
              </label>
              <LoRASelector selected={loras} onChange={setLoras} compact />
            </div>
          )}

          {/* Model Override */}
          <div className="mt-3">
            <CheckpointOverride
              value={checkpointOverride}
              onChange={setCheckpointOverride}
              compact
            />
          </div>

          {/* Resolution (megapixels) */}
          <div className="mt-3">
            <MegapixelsControl
              megapixels={userMegapixels}
              onChange={setUserMegapixels}
              compact
              disabled={!imageDrivers.find((d) => d.driver_id === "qwen_image_edit")?.supports_megapixels}
            />
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 mt-2">
        <div className="flex-1" />
        <button
          onClick={handleCreateAndGenerate}
          disabled={busy || (isFirstShotInScene && !newPrompt.trim())}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium rounded-lg transition-colors"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {busy ? (poll.status || "Working...") : (
            <span className="flex items-center gap-1.5">
              Create & Generate
              <kbd className="hidden sm:inline text-[9px] px-1 py-0.5 rounded bg-white/10 border border-white/20">Ctrl+↵</kbd>
            </span>
          )}
        </button>
      </div>
      {poll.error && <p className="mt-2 text-xs text-studio-danger bg-studio-danger/10 p-2 rounded-lg">{poll.error}</p>}

      {/* Shot assets */}
      <div className="mt-3 pt-3 border-t border-studio-border">
        <div className="flex items-center justify-between mb-2">
          <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider">
            Shot Assets {extraAssetCount > 0 && `(+${extraAssetCount} extra)`}
          </label>
          <button
            onClick={() => setShowAssetPicker(!showAssetPicker)}
            className="flex items-center gap-1 text-[10px] text-studio-accent hover:text-studio-accentHover transition-colors"
          >
            <Plus className="w-3 h-3" />
            Add asset
          </button>
        </div>

        {newShotAssets.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {newShotAssets.map((a) => (
              <div key={a.asset_id} className="flex items-center gap-1 px-2 py-1 bg-studio-bg border border-studio-border rounded-lg text-[10px]">
                {a.image_path && <img src={a.image_path} alt="" className="w-5 h-5 rounded object-cover" />}
                <span className="text-studio-text">{a.asset_name}</span>
                <span className="text-studio-muted capitalize">{a.role}</span>
                <button
                  onClick={() => setNewShotAssets(newShotAssets.filter((x) => x.asset_id !== a.asset_id))}
                  className="text-studio-muted hover:text-studio-danger transition-colors"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-studio-muted/50">
            {sceneRecipeCount > 0 ? `${sceneRecipeCount} scene recipe assets will be included` : "No assets selected"}
          </p>
        )}

        {showAssetPicker && (
          <div className="mt-2">
            <AssetPicker
              assets={availableAssets}
              onSelect={(a) => {
                setNewShotAssets([...newShotAssets, {
                  asset_id: a.id, asset_name: a.name,
                  image_path: a.primary_image, role: a.type,
                }]);
                setShowAssetPicker(false);
              }}
              onClose={() => setShowAssetPicker(false)}
              compact
            />
          </div>
        )}
      </div>

      {/* Linked reference images */}
      {!isFirstShotInScene && (
        <div className="mt-3 pt-3 border-t border-studio-border">
          <ShotFrameLinker
            shots={sortedShots}
            excludeId={undefined}
            linkedPaths={linkedImagePaths}
            onLink={(p) => !linkedImagePaths.includes(p) && setLinkedImagePaths([...linkedImagePaths, p])}
            onUnlink={(i) => setLinkedImagePaths(linkedImagePaths.filter((_, idx) => idx !== i))}
            show={showImageLinker}
            onToggle={() => setShowImageLinker(!showImageLinker)}
          />
        </div>
      )}

      <p className="mt-2 text-[10px] text-studio-muted/50">Ctrl+Enter to generate · Shot name auto-derived from prompt</p>
    </div>
  );
}
