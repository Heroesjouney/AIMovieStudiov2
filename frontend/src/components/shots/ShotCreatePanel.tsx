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
  ringViews?: { angle: number; url: string }[];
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
  referenceFrameUrl, widgetPreviousShots, actionAxisAngle, lastShotAngle, ringViews,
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
  // Candidates survive navigation: completion fires even while this panel is
  // unmounted (the poll chain is module-level), so results live in the global
  // store. Hydrate on mount — without this, switching scenes mid-render lost them.
  useEffect(() => {
    const pc = useStudioStore.getState().pendingCandidates;
    // Only hydrate if the candidates' shot belongs to THIS scene — otherwise a
    // stale pick from another scene would surface here.
    if (pc && !masterCandidates && sortedShots.some((s) => s.id === pc.shotId)) {
      setCandidateMode(pc.mode);
      setMasterCandidates(pc.candidates);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [lensMm, setLensMm] = useState<number | null>(null);
  type SubjectDot = { id: string; name: string; x: number; y: number; color: string; touched: boolean };
  const [subjectDots, setSubjectDots] = useState<SubjectDot[]>([]);
  const [activeDotId, setActiveDotId] = useState<string | null>(null);
  const [masterShotId, setMasterShotId] = useState<string | null>(null);
  const [candidateMode, setCandidateMode] = useState<"master" | "coverage">("master");
  const [coverage2x, setCoverage2x] = useState(false);

  // Composition subjects: one dot per scene character (max 3), generic subject
  // fallback when the scene has no character assets. Dots default to an evenly
  // spread arrangement; only user-touched dots compile into placement intent —
  // untouched dots are possibilities, not instructions.
  const DOT_COLORS = ["#34d399", "#fbbf24", "#22d3ee"];
  const sceneCharacters = assets
    .filter((a) => a.type === "character" && (sceneRecipeAssetIds.has(a.id) || newShotAssets.some((na) => na.asset_id === a.id)))
    .slice(0, 3);
  // Compile names bind position to identity IN LANGUAGE — they must be words a
  // diffusion model understands, not asset filenames. "Generated character
  // 1796078766190 - Character Sheet positioned on the left third" binds nothing.
  // Prefer a short clean name token; fall back to description-derived gender.
  const shortCharacterName = (c: any): string => {
    const cleaned = (c.name || "")
      .split(" - ")[0]
      .replace(/_cutout|_photoreal/gi, "")
      .replace(/_/g, " ")
      .trim();
    const first = cleaned.split(/\s+/)[0] || "";
    if (/^[A-Za-z]{2,12}$/.test(first) && !/^generated$/i.test(first) && cleaned.length <= 24) {
      return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
    }
    const d = (c.description || "").toLowerCase();
    if (/woman|female|she/.test(d)) return "the woman";
    if (/man|male|he/.test(d)) return "the man";
    return "the character";
  };
  const defaultDots = (): SubjectDot[] => {
    const names = sceneCharacters.length > 0 ? sceneCharacters.map(shortCharacterName) : ["subject"];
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
  const [anchorOverride, setAnchorOverride] = useState<string | null>(null);
  const [showAnchorPicker, setShowAnchorPicker] = useState(false);
  // Anchor fallthrough: explicit user pick > derive-from-shot > scene master.
  const effectiveRefUrl = anchorOverride || anchorShot?.frame_image_path || referenceFrameUrl;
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
      // Storyboard names read as shots, not camera telemetry: the action prompt
      // when there is one, otherwise framing language ("Close-up — low angle").
      // Camera numbers live in the recipe metadata where they belong.
      let shotName: string;
      if (newPrompt.trim()) {
        shotName = newPrompt.trim().slice(0, 40) + (newPrompt.trim().length > 40 ? "..." : "");
      } else if (wasFirstShot) {
        shotName = "Establishing shot";
      } else {
        const sizeLabel = camZoom >= 9 ? "Extreme close-up" : camZoom >= 7 ? "Close-up" : camZoom >= 4 ? "Medium shot" : "Wide shot";
        const angleLabel = camVertical <= -15 ? "low angle" : camVertical >= 15 ? "high angle" : "";
        shotName = angleLabel ? `${sizeLabel} — ${angleLabel}` : sizeLabel;
      }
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
        const nonDefaultAnchor = anchorOverride || anchorShot?.frame_image_path;
        if (nonDefaultAnchor) extraParams.anchor_frame = nonDefaultAnchor;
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
            setCandidateMode("master");
            setMasterCandidates(results);
            useStudioStore.getState().setPendingCandidates({ shotId: shot.id, mode: "master", candidates: results });
          },
          { intervalMs: 3000, jobId: jobs[0].job_id }
        );
        return;
      }

      // COVERAGE CANDIDATES: same lottery logic as masters — one render is a
      // roll of the dice, two seeds is a choice. Opt-in because it doubles
      // render time per shot.
      if (coverage2x) {
        const baseSeed = advSeed ? parseInt(advSeed) : Math.floor(Math.random() * 2 ** 31);
        poll.setStatus("Rendering 2 coverage candidates...");
        const jobs: GenerationResponse[] = [];
        for (let i = 0; i < 2; i++) {
          const r = await generateShotFrame(
            shot.id, fullPrompt, "auto",
            advNegativePrompt || undefined,
            outW, outH,
            baseSeed + i,
            linkedImagePaths.length > 0 ? linkedImagePaths : undefined,
            advDenoise ? parseFloat(advDenoise) : undefined,
            advCfg ? parseFloat(advCfg) : undefined,
            advSteps ? parseInt(advSteps) : undefined,
            camHorizontal, camVertical, camZoom,
            selectedPresetId || undefined,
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
              : { status: "failed", image_urls: [], error_message: "Both coverage candidates failed" };
          },
          async () => {
            setMasterShotId(shot.id);
            setCandidateMode("coverage");
            setMasterCandidates(results);
            useStudioStore.getState().setPendingCandidates({ shotId: shot.id, mode: "coverage", candidates: results });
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
      setMasterCandidates(null); useStudioStore.getState().setPendingCandidates(null);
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
  // Lighting analysis for master candidates — the pick is the scene's destiny,
// and brightness/contrast are invisible to the eye at thumbnail size. Mean
// luminance tells you if the frame is too dark to anchor coverage; contrast
// (stddev) tells you if the lighting is flat.
function useImageLighting(url: string): { mean: number; contrast: number } | null {
  const [stats, setStats] = useState<{ mean: number; contrast: number } | null>(null);
  useEffect(() => {
    if (!url) { setStats(null); return; }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        const s = 48;
        c.width = s; c.height = s;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, s, s);
        const data = ctx.getImageData(0, 0, s, s).data;
        let sum = 0, sumSq = 0, n = 0;
        for (let i = 0; i < data.length; i += 4) {
          const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          sum += lum; sumSq += lum * lum; n++;
        }
        const mean = sum / n;
        const contrast = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
        if (!cancelled) setStats({ mean: mean / 255, contrast: contrast / 255 });
      } catch { if (!cancelled) setStats(null); }
    };
    img.onerror = () => { if (!cancelled) setStats(null); };
    img.src = url;
    return () => { cancelled = true; };
  }, [url]);
  return stats;
}

function LightingBadge({ url }: { url: string }) {
  const stats = useImageLighting(url);
  if (!stats) return null;
  const dark = stats.mean < 0.25;
  const flat = stats.contrast < 0.12;
  const label = `${Math.round(stats.mean * 100)}% · ±${Math.round(stats.contrast * 100)}`;
  return (
    <span
      className={`absolute top-1 left-1 text-[8px] font-bold px-1 rounded backdrop-blur-sm ${
        dark ? "bg-red-900/80 text-red-200" : flat ? "bg-yellow-900/80 text-yellow-200" : "bg-black/50 text-white/70"
      }`}
      title={`Mean luminance ${label}${dark ? " — very dark master: coverage inherits this lighting" : ""}${flat ? " — flat lighting: low visual depth" : ""}`}
    >
      ☀{Math.round(stats.mean * 100)}%{flat ? " flat" : ""}{dark ? " dark" : ""}
    </span>
  );
}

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
    setAnchorOverride(null);
    setShowAnchorPicker(false);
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
            {candidateMode === "master"
              ? "Pick the master — this frame anchors all coverage in the scene"
              : "Pick the keeper — two seeds, same shot"}
          </p>
          <div className={`grid gap-2 ${masterCandidates.length > 2 ? "grid-cols-3" : "grid-cols-2"}`}>
            {masterCandidates.map((url, i) => (
              <button key={i} onClick={() => handlePickMaster(url)} disabled={pickingMaster}
                className="group relative rounded-lg overflow-hidden border-2 border-studio-border hover:border-amber-400 focus:border-amber-400 transition-all disabled:opacity-50">
                <img src={url} alt={`Candidate ${i + 1}`} className="w-full h-full object-cover" />
                <LightingBadge url={url} />
                <span className="absolute inset-0 bg-amber-400/0 group-hover:bg-amber-400/10 transition-colors" />
                <span className="absolute bottom-1 right-1 text-[9px] font-bold text-white/80 bg-black/50 px-1 rounded">
                  {i + 1}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between mt-1.5">
            <p className="text-[9px] text-studio-muted">{candidateMode === "master"
              ? "Click the best frame — consistency of the whole scene depends on it."
              : "The pick gets the precision crop and identity check like any coverage frame."}</p>
            <button onClick={() => { setMasterCandidates(null); useStudioStore.getState().setPendingCandidates(null); }} disabled={pickingMaster}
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
                <div className="shrink-0 flex flex-col gap-2 rounded-xl border border-studio-border bg-studio-panel/60 p-2.5" style={{ width: 424 }}>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-studio-muted">Composition</span>
                  {/* Passive anchor reference — what the coverage re-renders from */}
                  <div
                    className="rounded-lg overflow-hidden border border-studio-border relative bg-black"
                    style={{ aspectRatio: masterW && masterH ? `${masterW} / ${masterH}` : "16 / 9" }}
                  >
                    <img src={effectiveRefUrl} alt="Anchor" className="absolute inset-0 w-full h-full object-contain" />
                    <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded text-[8px] font-bold bg-black/70 text-white/80 pointer-events-none">
                      ANCHOR — coverage re-renders from this frame
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAnchorPicker(!showAnchorPicker)}
                      className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded text-[8px] font-bold bg-black/70 text-studio-accent hover:bg-studio-accent hover:text-white transition-colors"
                      title="Pick a different anchor frame"
                    >
                      change
                    </button>
                  </div>

                  {/* Anchor picker — every rendered frame in the scene is a
                      candidate reference. The anchor controls what the coverage
                      re-renders from: environment, layout, lighting, positions. */}
                  {showAnchorPicker && (
                    <div className="rounded-lg border border-studio-border bg-studio-panel p-1.5 animate-fade-in">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[8px] font-semibold text-studio-muted uppercase tracking-wider">Pick anchor frame</span>
                        {(anchorOverride || anchorShot?.frame_image_path) && (
                          <button
                            type="button"
                            onClick={() => { setAnchorOverride(null); setShowAnchorPicker(false); }}
                            className="text-[8px] text-studio-muted hover:text-studio-accent"
                          >
                            reset to master
                          </button>
                        )}
                      </div>
                      <div className="flex gap-1 overflow-x-auto pb-0.5">
                        {sortedShots.filter((s) => s.frame_image_path).map((s) => {
                          const active = effectiveRefUrl === s.frame_image_path;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => { setAnchorOverride(s.frame_image_path); setShowAnchorPicker(false); }}
                              className={`shrink-0 w-20 rounded overflow-hidden border-2 transition-all ${
                                active ? "border-studio-accent" : "border-studio-border hover:border-studio-accent/50"
                              }`}
                              title={s.name}
                            >
                              <img src={s.frame_image_path!} alt={s.name} className="w-full block" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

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
                        className="absolute w-7 h-7 rounded-full border-2 flex items-center justify-center pointer-events-none z-10 transition-opacity"
                        style={{
                          left: `calc(${d.x * 100}% - 14px)`,
                          top: `calc(${d.y * 100}% - 14px)`,
                          borderColor: d.color,
                          backgroundColor: `${d.color}44`,
                          boxShadow: d.id === activeDotId ? `0 0 10px ${d.color}` : undefined,
                          opacity: d.touched ? 1 : 0.45,
                        }}
                      >
                        <span className="text-[10px] font-bold text-white drop-shadow">{d.name.replace(/^the /, "").charAt(0).toUpperCase()}</span>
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
              <div className="shrink-0 flex flex-col rounded-xl border border-studio-border bg-studio-panel/60 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-studio-border/60">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-studio-muted">Camera Orbit</span>
                  <span className="text-[10px] font-mono text-studio-accent tabular-nums">
                    {camHorizontal}° · {camVertical > 0 ? "+" : ""}{camVertical}° · z{camZoom.toFixed(1)}
                  </span>
                </div>
                <div className="w-[440px] h-[440px]">
                <CameraAngleWidget
                  horizontalAngle={camHorizontal}
                  verticalAngle={camVertical}
                  zoom={camZoom}
                  onChange={(h, v, z) => { setCamHorizontal(h); setCamVertical(v); setCamZoom(z); }}
                  referenceImageUrl={effectiveRefUrl || undefined}
                  ringViews={ringViews}
                  referenceLabel={(anchorOverride || anchorShot?.frame_image_path) ? "ANCHOR" : "MASTER"}
                  referenceAngle={(() => {
                    const anchorShotObj = sortedShots.find((s) => s.frame_image_path === effectiveRefUrl);
                    return anchorShotObj?.generation_recipe?.params?.horizontal_angle ?? 0;
                  })()}
                  previousShots={widgetPreviousShots}
                  actionAxisAngle={actionAxisAngle}
                  isPOV={selectedPresetId === "pov"}
                />
                </div>
                <div className="px-3 py-2 border-t border-studio-border/60 bg-studio-bg/60">
                  <span className="text-[10px] text-studio-accent/90 font-mono leading-snug">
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
              </div>
              <div className="w-64 shrink-0 flex flex-col rounded-xl border border-studio-border bg-studio-panel/60 overflow-hidden">
                <div className="px-3 py-2 border-b border-studio-border/60">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-studio-muted">Camera Controls</span>
                </div>
                <div className="flex flex-col gap-4 px-3 py-3 overflow-y-auto" style={{ maxHeight: 476 }}>

                  {/* Angle sliders — the primary numeric controls, full width */}
                  <div className="flex flex-col gap-2.5">
                    {([
                      { label: "Orbit", hint: "horizontal angle around subject", min: 0, max: 360, step: 5, val: camHorizontal, set: (v: number) => setCamHorizontal(v), fmt: `${camHorizontal}°` },
                      { label: "Tilt", hint: "vertical angle — negative is low-angle", min: -30, max: 60, step: 5, val: camVertical, set: (v: number) => setCamVertical(v), fmt: `${camVertical > 0 ? "+" : ""}${camVertical}°` },
                      { label: "Zoom", hint: "framing — wide to extreme close-up", min: 0, max: 12, step: 0.5, val: camZoom, set: (v: number) => setCamZoom(v), fmt: camZoom.toFixed(1) },
                    ] as const).map((s) => (
                      <div key={s.label} title={s.hint}>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider">{s.label}</label>
                          <span className="text-[10px] font-mono text-studio-accent tabular-nums bg-studio-accent/10 px-1.5 py-0.5 rounded">{s.fmt}</span>
                        </div>
                        <input type="range" min={s.min} max={s.max} step={s.step} value={s.val}
                          onChange={(e) => s.set(parseFloat(e.target.value))} className="w-full accent-studio-accent" />
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-studio-border/60" />

                  {/* Lens character */}
                  <div>
                    <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1.5">Lens</label>
                    <select value={lensMm ?? ""} onChange={(e) => setLensMm(e.target.value ? Number(e.target.value) : null)}
                      className="w-full bg-studio-bg border border-studio-border rounded-lg px-2 py-1.5 text-[11px] text-studio-text focus:border-studio-accent focus:outline-none"
                      title="Lens character — drives depth of field and bokeh">
                      <option value="">Auto (zoom-derived)</option>
                      <option value="35">35mm — deep focus</option>
                      <option value="50">50mm — natural</option>
                      <option value="85">85mm — shallow</option>
                      <option value="100">100mm — bokeh</option>
                    </select>
                  </div>

                  <div className="border-t border-studio-border/60" />

                  {/* Composition snap — quick thirds placement */}
                  <div>
                    <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1.5">Subject Position</label>
                    <div className="flex items-center gap-2.5">
                      <div className="grid grid-cols-3 gap-1 w-20 shrink-0" title="Snap subject placement to thirds — or click the composition frame for fine control">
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
                      <p className="text-[10px] text-studio-muted leading-snug">Snap to thirds — or drag in the composition frame for fine control</p>
                    </div>
                  </div>

                  <div className="border-t border-studio-border/60" />

                  {/* Shot presets — the fast path */}
                  <div>
                    <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1.5">Shot Presets</label>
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
                placeholder="Default (4)"
                className="w-full bg-studio-panel border border-studio-border rounded-lg px-2 py-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider block mb-1">Steps</label>
              <input
                type="number" min="1" max="50"
                value={advSteps}
                onChange={(e) => setAdvSteps(e.target.value)}
                placeholder="Default (32)"
                className="w-full bg-studio-panel border border-studio-border rounded-lg px-2 py-1.5 text-[10px] focus:border-studio-accent focus:outline-none"
              />
            </div>
          </div>
          <p className="text-[9px] text-studio-muted">
            Denoise: 1.0 = new composition, 0.75 = light edit, 0.5 = minimal changes. Defaults: steps 32, CFG 4.0 — the vanilla qwen quality regime; the negative prompt is live at these settings. Drop steps below 16 only for fast drafts (turbo engages, CFG should return to 1).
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
        {!isFirstShotInScene && (
          <label
            className="flex items-center gap-1.5 cursor-pointer select-none"
            title="Render two seeds and pick the keeper — doubles render time, roughly halves bad shots"
          >
            <input
              type="checkbox"
              checked={coverage2x}
              onChange={(e) => setCoverage2x(e.target.checked)}
              className="w-3 h-3 accent-studio-accent"
            />
            <span className="text-[10px] text-studio-muted">2× candidates</span>
          </label>
        )}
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
