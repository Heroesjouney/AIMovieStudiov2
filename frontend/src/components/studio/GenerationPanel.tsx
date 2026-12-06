"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useStudioStore } from "@/lib/store";
import { generateImage, checkGenerationStatus, saveGeneratedToAsset, fetchAssets, enhancePrompt } from "@/lib/api";
import { LoRASelector, type LoRASelection } from "@/components/shared/LoRASelector";
import { StepsCfgControl } from "@/components/shared/StepsCfgControl";
import { MegapixelsControl } from "@/components/shared/MegapixelsControl";
import { CheckpointOverride } from "@/components/shared/CheckpointOverride";
import {
  Sparkles, Loader2, Save, Download, Check, RotateCcw,
  Dices, ChevronDown, Settings, Clock, X, Layers, ImagePlus,
} from "lucide-react";

// =============================================================================
// Constants
// =============================================================================

// Type-aware aspect presets. Every option must respect the model's honest
// pixel budget: qwen 2.1 tops out near 2MP — beyond that it tiles priors,
// below ~1MP fine texture starves. Locations get cinematic ratios at the full
// 2MP envelope; subjects get subject-appropriate frames. A preset must NEVER
// secretly downgrade render density (the old 1280x720 "Wide" did exactly that).
const ASPECT_PRESETS_BY_TYPE: Record<string, { id: string; label: string; w: number; h: number }[]> = {
  location: [
    { id: "cinematic", label: "Cinematic", w: 2176, h: 912 },   // 2.39:1, ~2MP — the default canon frame
    { id: "widescreen", label: "Widescreen", w: 1920, h: 1088 }, // 16:9, ~2.1MP — TV/streaming finish
    { id: "vista", label: "Vista", w: 1824, h: 992 },           // 1.85:1, ~1.8MP — theatrical standard
    { id: "canyon", label: "Vertical", w: 1088, h: 1920 },      // 9:16, ~2.1MP — urban canyons, towers, waterfalls
  ],
  character: [
    { id: "fullbody", label: "Full Body", w: 1152, h: 1728 },   // 2:3, ~2MP — head-to-toe sheets with headroom
    { id: "bust", label: "Bust", w: 1248, h: 1664 },            // 3:4, ~2.1MP — portrait/upper-body reference
    { id: "sheet", label: "Sheet", w: 1408, h: 1408 },          // square ~2MP — turnaround-style layout room
  ],
  prop: [
    { id: "square", label: "Square", w: 1408, h: 1408 },        // centered object canon
    { id: "horizontal", label: "Horizontal", w: 1664, h: 1248 },// 4:3 — weapons, tools, long objects
    { id: "tall", label: "Tall", w: 1248, h: 1664 },            // standing objects, furniture, bottles
  ],
  vehicle: [
    { id: "profile", label: "Profile", w: 1920, h: 1088 },      // 16:9 — side elevation reads full length
    { id: "wide", label: "Wide", w: 2176, h: 912 },             // 2.39:1 — dramatic cinematic stance
    { id: "box", label: "Box", w: 1408, h: 1408 },              // square — 3/4 view design canon
  ],
  default: [
    { id: "square", label: "Square", w: 1024, h: 1024 },
    { id: "portrait", label: "Portrait", w: 768, h: 1024 },
    { id: "landscape", label: "Landscape", w: 1024, h: 768 },
    { id: "vertical", label: "Vertical", w: 720, h: 1280 },
  ],
};

const PROMPT_PRESETS_BY_TYPE: Record<string, { id: string; label: string; text: string }[]> = {
  // Presets are seeds, not finished prompts — but they must MODEL good promptcraft.
  // At CFG 1.0 the positive channel is all there is, so every preset carries its own
  // light, material, and atmosphere language instead of relying on the scaffold alone.
  character: [
    { id: "hero", label: "Hero", text: "Full-body character design of a heroic figure, weathered leather and steel armor with battle-worn edges, confident contrapposto stance, strong jaw, determined eyes catching warm rim light, intricate costume seams and materials, photorealistic detail" },
    { id: "villain", label: "Villain", text: "Full-body character design of a sinister antagonist, impeccably tailored dark attire with subtle texture, controlled menacing stillness, sharp cheekbones caught in cold side-light, expensive fabrics contrasting brutalist jewelry, photorealistic detail" },
    { id: "civilian", label: "Civilian", text: "Full-body character design of an everyday person, lived-in casual clothing with natural wrinkles and wear, relaxed unposed stance, soft window-light modeling, authentic skin texture, the kind of face you pass on the street, photorealistic detail" },
    { id: "sci-fi-crew", label: "Sci-Fi Crew", text: "Full-body character design of a starship crew officer, fitted utility jumpsuit with mission patches and embedded tech seams, magnetic boots, competent confident posture, cool overhead lighting with console glow accents, photorealistic detail" },
    { id: "period", label: "Period", text: "Full-body character design of a 19th century figure, era-authentic layered garments with correct fabric weight and construction, natural period posture, soft candlelit warmth, historically accurate details down to buttons and stitching, photorealistic" },
  ],
  location: [
    { id: "alien", label: "Alien World", text: "vast alien planet landscape, rust-red cracked basalt plains stretching to a hazy horizon, twin pale suns low in a lavender sky, towering crystalline rock spires catching warm light, thin atmospheric haze softening distant mesas, wind-carved textures in the foreground" },
    { id: "city-night", label: "City Night", text: "dense city street at night, rain-slicked asphalt reflecting neon signage, towering buildings forming a canyon of light, steam rising from vents, deep atmospheric haze, distant traffic bokeh, cinematic urban noir mood" },
    { id: "interior", label: "Interior", text: "lived-in interior space, furniture arranged with the logic of daily use, warm practical light sources mixed with cool window light, textured walls showing age, ceiling detail and floor material both present, a room with history" },
    { id: "nature", label: "Wilderness", text: "expansive wilderness valley, ancient forest giving way to a river-carved basin, mountain silhouettes layered in atmospheric haze, golden hour raking light across terrain, foreground wildflowers catching the sun, vast sense of untouched scale" },
    { id: "sci-fi-int", label: "Sci-Fi Interior", text: "spaceship command deck interior, wraparound viewport revealing starfield, holographic displays casting cyan light on brushed metal surfaces, ergonomic stations with lived-in wear, recessed atmospheric lighting, volumetric depth" },
    { id: "ruins", label: "Ruins", text: "ancient temple ruins reclaimed by jungle, massive weathered stone columns fractured by time, vines cascading through broken vaults, godrays piercing the canopy overhead, moss-covered carvings, humid atmospheric depth, archaeological silence" },
  ],
  prop: [
    { id: "weapon", label: "Weapon", text: "detailed weapon design, ornate hilt with engraved filigree, polished blade catching a single hard light source, material contrast between steel brass and leather wrap, museum-quality craftsmanship" },
    { id: "artifact", label: "Artifact", text: "ancient mystical artifact, glowing runes carved into weathered stone surface, patina of centuries, inner magical luminescence spilling from cracks, tactile material depth" },
    { id: "gadget", label: "Gadget", text: "futuristic handheld gadget, machined aluminum unibody with glowing status indicators, visible micro-engineering detail, the industrial design logic of a real product, subtle screen reflections" },
    { id: "heirloom", label: "Heirloom", text: "worn personal heirloom object, decades of handling polished into its surfaces, scratches and patina telling their story, soft sentimental lighting, intimate material detail" },
  ],
  vehicle: [
    { id: "car", label: "Car", text: "sleek car design in three-quarter view, sculpted bodywork reflecting a studio-grade lighting rig, panel gaps and surfacing with manufacturing precision, detailed wheels and brake hardware" },
    { id: "spaceship", label: "Spaceship", text: "futuristic spacecraft exterior, aerodynamic hull plating with visible panel construction, engine glow casting warm light on rear surfaces, battle-worn weathering on leading edges, believable aerospace engineering" },
    { id: "creature", label: "Creature Mount", text: "fantasy creature mount in profile, anatomically coherent musculature under textured hide, saddle and tack integrated into its physiology, breathing living presence, detailed skin surfaces" },
  ],
  style: [
    { id: "color", label: "Color Palette", text: "color palette reference sheet, cinematic teal and amber grade, swatches showing shadow midtone and highlight treatment, gradient samples of atmospheric haze color" },
    { id: "noir", label: "Noir Grade", text: "visual style reference, high-contrast noir cinematography, hard shadows, venetian blind light patterns, smoke curling through shafts of light, monochrome with silver highlight detail" },
    { id: "mood", label: "Mood Board", text: "visual mood board reference, golden hour warmth, long shadows, nostalgic haze, texture samples of weathered wood and linen, lighting references for magic-hour cinematography" },
  ],
  effect: [
    { id: "fire", label: "Fire", text: "visual effect reference, fire and flame progression in multiple stages, volumetric smoke behavior, ember particles with motion blur, heat distortion, photorealistic combustion" },
    { id: "magic", label: "Magic", text: "visual effect reference, magical energy in multiple intensity stages, volumetric glow interaction with environment, particle behavior, light cast on surrounding surfaces" },
    { id: "weather", label: "Weather", text: "visual effect reference, weather atmosphere progression, rain sheets with wind direction, volumetric fog banks, lightning illumination of cloud structure, environmental interaction" },
  ],
};

const ASSET_TYPES = [
  { id: "character", label: "Character" },
  { id: "location", label: "Location" },
  { id: "prop", label: "Prop" },
  { id: "vehicle", label: "Vehicle" },
  { id: "style", label: "Style" },
  { id: "effect", label: "Effect" },
];

const DEFAULT_NEG_PROMPT = "background, scenery, environment, landscape, gradient background, colored background, shadow on background";

export function GenerationPanel({ projectId }: { projectId: string }) {
  const {
    imageDrivers,
    selectedImageDriver,
    setSelectedImageDriver,
    assets,
    setAssets,
    activeImageJob, setActiveImageJob,
  } = useStudioStore();

  const [prompt, setPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState(DEFAULT_NEG_PROMPT);
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [seed, setSeed] = useState("");
  const [assetName, setAssetName] = useState("");
  const [assetType, setAssetType] = useState("character");
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState("");
  const [resultImages, setResultImages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [savedIndices, setSavedIndices] = useState<Set<number>>(new Set());

  // Advanced settings toggle
  const [showAdvanced, setShowAdvanced] = useState(false);

  // LoRA selections
  const [loras, setLoras] = useState<LoRASelection[]>([]);
  const [checkpointOverride, setCheckpointOverride] = useState("");

  // Reference images for image-to-image (up to 3, the qwen_image_edit workflow limit)
  const [referenceAssetIds, setReferenceAssetIds] = useState<string[]>([]);
  const [showRefPicker, setShowRefPicker] = useState(false);

  // Steps & CFG overrides
  const [userSteps, setUserSteps] = useState<number | null>(32);
  const [userCfg, setUserCfg] = useState<number | null>(4.0);
  const [userMegapixels, setUserMegapixels] = useState<number | null>(null);

  // Prompt history
  const [promptHistory, setPromptHistory] = useState<string[]>([]);
  const [showPromptHistory, setShowPromptHistory] = useState(false);

  // Generation elapsed timer
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const elapsedRef = useRef<number | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollGenerationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollRef.current !== null) clearTimeout(pollRef.current);
      pollRef.current = null;
      if (elapsedRef.current !== null) window.clearInterval(elapsedRef.current);
      elapsedRef.current = null;
    };
  }, []);

  // Lightbox
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  // Lightbox seclusion: hide the app root while enlarged — compositor-proof
  useEffect(() => {
    if (!lightboxUrl) return;
    document.body.dataset.lightbox = String((parseInt(document.body.dataset.lightbox || "0", 10) || 0) + 1);
    return () => { { const _n = (parseInt(document.body.dataset.lightbox || "0", 10) || 1) - 1; if (_n > 0) document.body.dataset.lightbox = String(_n); else delete document.body.dataset.lightbox; } };
  }, [lightboxUrl]);


  const activePresets = PROMPT_PRESETS_BY_TYPE[assetType] || [];
  const referenceAssets = referenceAssetIds
    .map((id) => assets.find((a) => a.id === id))
    .filter((a): a is (typeof assets)[number] => !!a?.primary_image);

  // The stock negative prompt suppresses backgrounds/environments — correct for
  // isolated character/prop cutouts, destructive for locations. Swap it when the
  // type changes, unless the user has customized the text.
  useEffect(() => {
    setNegativePrompt((cur) => {
      if (assetType === "location" && cur === DEFAULT_NEG_PROMPT) return "";
      if (assetType !== "location" && cur === "") return DEFAULT_NEG_PROMPT;
      return cur;
    });
    // Locations are environments — they want cinematic width, not a square
    // snapshot. The canvas is ~2MP at 2.39:1: for txt2img drivers (z-image)
    // width×height IS the render density, and for qwen it matches what the
    // 2MP megapixels default produces — one correct value for both pipelines.
    // Assertive, not conditional: choosing "location" IS the intent signal —
    // whatever the canvas was, environments get the full wide frame. The user
    // can still shrink it afterwards; the snap only fires at type-switch time.
    if (assetType === "location" && (width !== 2176 || height !== 912)) {
      setWidth(2176);
      setHeight(912);
    } else if (assetType !== "location" && width === 2176 && height === 912) {
      setWidth(1024);
      setHeight(1024);
    }
    // Detail-density defaults: environments fill the frame edge-to-edge with
    // fine texture and starve at 1MP; subjects survive it. 2MP is the quality
    // knee for locations — beyond that, render time climbs faster than detail.
    setUserMegapixels((cur) => {
      if (assetType === "location" && (cur === null || cur <= 1.0)) return 2.0;
      if (assetType !== "location" && cur === 2.0) return null;
      return cur;
    });
  }, [assetType]);

  const refreshAssets = useCallback(async () => {
    try {
      const fresh = await fetchAssets(projectId);
      setAssets(fresh);
    } catch {}
  }, [projectId, setAssets]);

  // Snap output dimensions to the first reference's aspect ratio at ~1MP.
  // Without this the workflow scales the reference into a mismatched canvas,
  // and the model fills the extra space with empty margins.
  const snapDimsToReference = useCallback((imageUrl: string) => {
    const img = new Image();
    img.onload = () => {
      const ar = img.naturalWidth / img.naturalHeight;
      if (!isFinite(ar) || ar <= 0) return;
      const w = Math.round(Math.sqrt(1_000_000 * ar) / 16) * 16;
      const h = Math.round(w / ar / 16) * 16;
      setWidth(w);
      setHeight(h);
    };
    img.src = imageUrl;
  }, []);

  const stopElapsedTimer = () => {
    if (elapsedRef.current) {
      window.clearInterval(elapsedRef.current);
      elapsedRef.current = null;
    }
  };

  const startElapsedTimer = () => {
    setElapsedSeconds(0);
    stopElapsedTimer();
    elapsedRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
  };

  // Resume polling for an in-progress image job when component mounts
  useEffect(() => {
    const job = useStudioStore.getState().activeImageJob;
    if (!job) return;

    setGenerating(true);
    setStatus("Resuming image status check...");
    startElapsedTimer();

    const generation = ++pollGenerationRef.current;
    const isCurrent = () => mountedRef.current && pollGenerationRef.current === generation
      && useStudioStore.getState().activeImageJob?.job_id === job.job_id;
    let pollErrors = 0;
    const pollOnce = async () => {
      if (!isCurrent()) return;
      try {
        const statusResp = await checkGenerationStatus(job.job_id, job.model_id);
        if (!isCurrent()) return;
        pollErrors = 0;
        if (statusResp.status === "completed") {
          pollRef.current = null;
          setResultImages(statusResp.image_urls || []);
          setStatus("Completed!");
          stopElapsedTimer();
          setGenerating(false);
          setActiveImageJob(null);
          return;
        } else if (statusResp.status === "failed") {
          pollRef.current = null;
          setError(statusResp.error_message || "Generation failed");
          stopElapsedTimer();
          setGenerating(false);
          setActiveImageJob(null);
          return;
        } else {
          setStatus(statusResp.status === "in_queue" ? "In queue..." : "Processing...");
        }
      } catch (err) {
        if (!isCurrent()) return;
        pollErrors++;
        if (pollErrors >= 5) {
          pollRef.current = null;
          setError("Lost connection to backend while polling.");
          stopElapsedTimer();
          setGenerating(false);
          setActiveImageJob(null);
          return;
        }
      }
      if (isCurrent()) pollRef.current = setTimeout(pollOnce, 2000);
    };
    pollRef.current = setTimeout(pollOnce, 2000);

    return () => {
      if (pollGenerationRef.current !== generation) return;
      pollGenerationRef.current++;
      if (pollRef.current !== null) clearTimeout(pollRef.current);
      pollRef.current = null;
      stopElapsedTimer();
    };
  }, []);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setError("Please enter a prompt");
      return;
    }
    const generation = ++pollGenerationRef.current;
    const isCurrent = () => mountedRef.current && pollGenerationRef.current === generation;
    if (pollRef.current !== null) clearTimeout(pollRef.current);
    pollRef.current = null;
    setGenerating(true);
    setError(null);
    setResultImages([]);
    setSavedIndices(new Set());
    setStatus("Submitting...");

    // Save prompt to history
    setPromptHistory((prev) => {
      const filtered = prev.filter((p) => p !== prompt.trim());
      return [prompt.trim(), ...filtered].slice(0, 10);
    });

    // Start elapsed timer
    startElapsedTimer();

    try {
      const refPaths = referenceAssets
        .map((a) => a.primary_image)
        .filter((p): p is string => !!p);
      // Subjects get isolation on white; locations get landscape enrichment —
      // at CFG 1.0 the positive prompt is the only quality channel, and a bare
      // location prompt renders muddy without atmosphere/scale/light language.
      const LOCATION_ENRICHMENT =
        ", cinematic wide establishing shot, the environment fills the entire frame edge to edge, " +
        "deep atmospheric perspective with haze softening the distance, detailed terrain and sky, " +
        "clear sense of scale, dramatic directional lighting, rich color depth, photorealistic, highly detailed";
      const bgSuffix = assetType !== "location"
        ? ", pure white background, isolated on white, no background"
        : LOCATION_ENRICHMENT;
      const finalPrompt = prompt + bgSuffix;
      const extraParams: Record<string, any> = {};
      if (loras.length > 0) {
        extraParams.loras = loras;
      }
      if (checkpointOverride) {
        extraParams.checkpoint_override = checkpointOverride;
      }
      if (userSteps !== null) extraParams.steps = userSteps;
      if (userCfg !== null) extraParams.cfg = userCfg;
      extraParams.megapixels = userMegapixels ?? Math.round((width * height) / 1e6 * 10) / 10;
      const response = await generateImage(
        finalPrompt,
        selectedImageDriver,
        negativePrompt || undefined,
        width,
        height,
        seed ? Number(seed) : undefined,
        refPaths,
        Object.keys(extraParams).length > 0 ? extraParams : undefined,
      );

      if (pollGenerationRef.current !== generation) return;
      if (response.status === "failed") {
        if (!isCurrent()) return;
        setError(response.error_message || "Generation failed");
        stopElapsedTimer();
        setGenerating(false);
        return;
      }

      setActiveImageJob({ job_id: response.job_id, model_id: selectedImageDriver });
      if (!isCurrent()) return;

      let genPollErrors = 0;
      const pollOnce = async () => {
        if (!isCurrent()) return;
        try {
          const statusResp = await checkGenerationStatus(response.job_id, selectedImageDriver);
          if (!isCurrent()) return;
          genPollErrors = 0;
          if (statusResp.status === "completed") {
            pollRef.current = null;
            setResultImages(statusResp.image_urls || []);
            setStatus("Completed!");
            stopElapsedTimer();
            setGenerating(false);
            setActiveImageJob(null);
            return;
          } else if (statusResp.status === "failed") {
            pollRef.current = null;
            setError(statusResp.error_message || "Generation failed");
            stopElapsedTimer();
            setGenerating(false);
            setActiveImageJob(null);
            return;
          } else {
            setStatus(statusResp.status === "in_queue" ? "In queue..." : "Processing...");
          }
        } catch (pollErr) {
          if (!isCurrent()) return;
          genPollErrors++;
          console.warn("[GenerationPanel] poll error:", pollErr);
          if (genPollErrors >= 5) {
            pollRef.current = null;
            setError("Lost connection to backend while polling. The image may still be generating — refresh later.");
            stopElapsedTimer();
            setGenerating(false);
            setActiveImageJob(null);
            return;
          }
        }
        if (isCurrent()) pollRef.current = setTimeout(pollOnce, 2000);
      };
      pollRef.current = setTimeout(pollOnce, 2000);
    } catch (err) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : "Failed to generate");
      stopElapsedTimer();
      setGenerating(false);
    }
  };

  // Ctrl+Enter to generate
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !generating && prompt.trim()) {
        e.preventDefault();
        handleGenerate();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [generating, prompt]);

  const handleReset = () => {
    pollGenerationRef.current++;
    if (pollRef.current) { clearTimeout(pollRef.current); pollRef.current = null; }
    stopElapsedTimer();
    setActiveImageJob(null);
    setPrompt("");
    setNegativePrompt(DEFAULT_NEG_PROMPT);
    setSeed("");
    setAssetName("");
    setResultImages([]);
    setSavedIndices(new Set());
    setError(null);
    setStatus("");
    setGenerating(false);
    setShowAdvanced(false);
    setShowPromptHistory(false);
    setElapsedSeconds(0);
    setLoras([]);
    setUserSteps(32);
    setUserCfg(4.0);
    setReferenceAssetIds([]);
    setShowRefPicker(false);
  };

  const handleSaveOne = async (index: number, imageUrl: string) => {
    const name = assetName.trim() || `Generated ${assetType} ${Date.now()}`;
    setSavingIndex(index);
    try {
      await saveGeneratedToAsset(projectId, imageUrl, name, assetType, prompt);
      setSavedIndices((prev) => new Set(prev).add(index));
      await refreshAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save asset");
    } finally {
      setSavingIndex(null);
    }
  };

  const handleSaveAll = async () => {
    const name = assetName.trim() || `Generated ${assetType} ${Date.now()}`;
    for (let i = 0; i < resultImages.length; i++) {
      if (savedIndices.has(i)) continue;
      setSavingIndex(i);
      try {
        const suffix = resultImages.length > 1 ? ` ${i + 1}` : "";
        await saveGeneratedToAsset(projectId, resultImages[i], `${name}${suffix}`, assetType, prompt);
        setSavedIndices((prev) => new Set(prev).add(i));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save asset");
        break;
      }
    }
    setSavingIndex(null);
    await refreshAssets();
  };

  const currentDriver = imageDrivers.find((d) => d.driver_id === selectedImageDriver);

  return (
    <div className="p-4 max-w-4xl mx-auto">
      <div className="mb-3">
        <h2 className="text-sm font-semibold">Asset Generation</h2>
        <p className="text-[11px] text-studio-muted mt-0.5">Generate characters, locations, props, and vehicles using AI models</p>
      </div>

      {/* Model selector */}
      <div className="mb-3">
        <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">
          Model
          <span className="normal-case opacity-50 ml-1.5">
            {currentDriver?.category === "cloud" ? (
              <span className="text-studio-accent">Cloud API</span>
            ) : currentDriver?.category === "local" ? (
              <span className="text-studio-success">Local ComfyUI</span>
            ) : null}
          </span>
        </label>
        <div className="relative">
          <select
            value={selectedImageDriver}
            onChange={(e) => setSelectedImageDriver(e.target.value)}
            className="w-full bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs focus:border-studio-accent focus:outline-none appearance-none cursor-pointer"
          >
            {imageDrivers.filter((d) => d.category === "cloud").length > 0 && (
              <optgroup label="Cloud APIs">
                {imageDrivers.filter((d) => d.category === "cloud").map((d) => (
                  <option key={d.driver_id} value={d.driver_id}>
                    {d.display_name}{d.requires_api_key ? " (requires API key)" : ""}
                  </option>
                ))}
              </optgroup>
            )}
            {imageDrivers.filter((d) => d.category === "local").length > 0 && (
              <optgroup label="Local ComfyUI">
                {imageDrivers.filter((d) => d.category === "local").map((d) => (
                  <option key={d.driver_id} value={d.driver_id}>{d.display_name}</option>
                ))}
              </optgroup>
            )}
          </select>
          <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-studio-muted">
            <ChevronDown className="w-3 h-3" />
          </div>
        </div>
        {/* Model info badges */}
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          <span className="px-2 py-0.5 text-[10px] rounded-full bg-studio-border/50 text-studio-muted">
            {currentDriver?.category === "cloud" ? "Cloud" : "Local"}
          </span>
          {currentDriver?.requires_api_key && (
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-studio-border/50 text-studio-muted">API Key</span>
          )}
          {currentDriver?.supported_features?.includes("image_to_image") && (
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-studio-border/50 text-studio-muted">Img2Img</span>
          )}
        </div>
        {imageDrivers.length === 0 && (
          <p className="text-[11px] text-studio-muted mt-1.5">No drivers available — check API keys and ComfyUI connection</p>
        )}
      </div>

      {/* Reference images — image-to-image mode */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider">
            Reference Images
            <span className="normal-case opacity-50 ml-1.5">
              {referenceAssets.length > 0
                ? `image-to-image · ${referenceAssets.length}/3`
                : "none — text-to-image"}
            </span>
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {referenceAssets.map((asset) => (
            <div key={asset.id} className="relative group w-14 h-14 rounded-lg overflow-hidden border border-studio-border">
              <img src={asset.primary_image ?? undefined} alt={asset.name} className="w-full h-full object-cover" />
              <button
                onClick={() => setReferenceAssetIds((prev) => prev.filter((id) => id !== asset.id))}
                className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 hover:bg-studio-danger transition-all"
                title="Remove reference"
              >
                <X className="w-2.5 h-2.5" />
              </button>
              <div className="absolute bottom-0 left-0 right-0 px-0.5 bg-gradient-to-t from-black/80 to-transparent">
                <p className="text-[8px] text-white truncate">{asset.name}</p>
              </div>
            </div>
          ))}
          {referenceAssets.length < 3 && (
            <div className="relative">
              <button
                onClick={() => setShowRefPicker(!showRefPicker)}
                className="w-14 h-14 rounded-lg border border-dashed border-studio-border hover:border-studio-accent text-studio-muted hover:text-studio-accent flex flex-col items-center justify-center gap-0.5 transition-all"
                title="Add reference image from library"
              >
                <ImagePlus className="w-4 h-4" />
                <span className="text-[8px]">Add ref</span>
              </button>
              {showRefPicker && (
                <div className="absolute left-0 top-full mt-1 z-20 w-72 max-h-64 overflow-y-auto bg-studio-panel border border-studio-border rounded-lg shadow-xl p-2">
                  <div className="flex items-center justify-between mb-1.5 px-0.5">
                    <p className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider">Pick from Library</p>
                    <button onClick={() => setShowRefPicker(false)} className="text-studio-muted hover:text-studio-text">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {assets
                      .filter((a) => a.primary_image && !referenceAssetIds.includes(a.id))
                      .map((asset) => (
                        <button
                          key={asset.id}
                          onClick={() => {
                            if (referenceAssetIds.length === 0 && asset.primary_image) snapDimsToReference(asset.primary_image);
                            setReferenceAssetIds((prev) => [...prev, asset.id]);
                            setShowRefPicker(false);
                          }}
                          className="relative aspect-square rounded-lg overflow-hidden border border-transparent hover:border-studio-accent transition-all"
                          title={asset.name}
                        >
                          <img src={asset.primary_image ?? undefined} alt={asset.name} className="w-full h-full object-cover" />
                          <div className="absolute bottom-0 left-0 right-0 px-0.5 bg-gradient-to-t from-black/80 to-transparent">
                            <p className="text-[8px] text-white truncate">{asset.name}</p>
                          </div>
                        </button>
                      ))}
                  </div>
                  {assets.filter((a) => a.primary_image && !referenceAssetIds.includes(a.id)).length === 0 && (
                    <p className="text-[10px] text-studio-muted/60 px-1 py-2">No more library assets with images</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Prompt */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider">Prompt</label>
          <div className="flex items-center gap-2">
            {promptHistory.length > 0 && (
              <div className="relative">
                <button
                  onClick={() => setShowPromptHistory(!showPromptHistory)}
                  className="text-[10px] text-studio-muted hover:text-studio-accent transition-colors flex items-center gap-1"
                >
                  <Clock className="w-3 h-3" />
                  History
                  <ChevronDown className="w-3 h-3" />
                </button>
                {showPromptHistory && (
                  <div className="absolute right-0 top-full mt-1 z-20 w-80 max-h-60 overflow-y-auto bg-studio-panel border border-studio-border rounded-lg shadow-xl">
                    {promptHistory.map((p, i) => (
                      <button
                        key={i}
                        onClick={() => { setPrompt(p); setShowPromptHistory(false); }}
                        className="w-full text-left px-3 py-2 text-[11px] text-studio-text hover:bg-studio-border/40 transition-colors border-b border-studio-border/30 last:border-0"
                      >
                        <p className="truncate">{p}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <span className={`text-[10px] ${prompt.length > 500 ? "text-studio-danger" : "text-studio-muted/50"}`}>
              {prompt.length} chars
            </span>
          </div>
        </div>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          className="w-full bg-studio-panel border border-studio-border rounded-lg px-2.5 py-2 text-xs text-studio-text focus:border-studio-accent focus:outline-none resize-none"
          placeholder="Describe the asset to generate..."
        />
        <div className="flex items-center gap-2 mt-1.5">
          <button
            disabled={enhancing || !prompt.trim()}
            onClick={async () => {
              setEnhancing(true);
              setEnhanceError(null);
              try {
                const r = await enhancePrompt(prompt, assetType);
                if (r.enhanced) setPrompt(r.enhanced);
              } catch (e) {
                setEnhanceError(e instanceof Error ? e.message : "enhance failed");
              } finally {
                setEnhancing(false);
              }
            }}
            className="px-2.5 py-1 text-[10px] rounded-md bg-studio-accent/10 border border-studio-accent/40 text-studio-accent hover:bg-studio-accent/20 disabled:opacity-40 disabled:cursor-not-allowed transition-all font-semibold"
            title="Rewrite this prompt with dense cinematographic language (takes ~20-60s, uses GPU)"
          >
            {enhancing ? "Enhancing..." : "Enhance with AI"}
          </button>
          {enhanceError && (
            <span className="text-[10px] text-studio-danger">{enhanceError}</span>
          )}
        </div>
        {/* Prompt presets (type-aware) */}
        {activePresets.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {activePresets.map((preset) => (
              <button
                key={preset.id}
                onClick={() => setPrompt(preset.text)}
                className="px-2 py-1 text-[10px] rounded-md bg-studio-panel border border-studio-border text-studio-muted hover:text-studio-accent hover:border-studio-accent/50 transition-all"
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Asset save options */}
      <div className="flex gap-3 mb-3">
        <div className="flex-1">
          <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">
            Save as <span className="normal-case opacity-50">(optional)</span>
          </label>
          <input
            value={assetName}
            onChange={(e) => setAssetName(e.target.value)}
            className="w-full bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs focus:border-studio-accent focus:outline-none"
            placeholder="Asset name..."
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">Type</label>
          <select
            value={assetType}
            onChange={(e) => setAssetType(e.target.value)}
            className="bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs focus:border-studio-accent focus:outline-none"
          >
            {ASSET_TYPES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Aspect ratio presets */}
      <div className="mb-3">
        <label className="text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5 block">
          Aspect Ratio
        </label>
        <div className="flex gap-1.5">
          {(ASPECT_PRESETS_BY_TYPE[assetType] || ASPECT_PRESETS_BY_TYPE.default).map((ar) => {
            const isActive = width === ar.w && height === ar.h;
            return (
              <button
                key={ar.id}
                onClick={() => { setWidth(ar.w); setHeight(ar.h); }}
                className={`px-2 py-1 text-[10px] font-medium rounded-md transition-all border ${
                  isActive
                    ? "bg-studio-accent/20 text-studio-accent border-studio-accent/40"
                    : "bg-studio-panel border-studio-border text-studio-muted hover:text-studio-text"
                }`}
              >
                {ar.label} <span className="opacity-50">{ar.w}×{ar.h}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Advanced Settings (collapsible) */}
      <div className="mb-3">
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-1.5 text-[10px] font-semibold text-studio-muted uppercase tracking-wider hover:text-studio-text transition-colors"
        >
          <Settings className="w-3 h-3" />
          Advanced Settings
          <ChevronDown className={`w-3 h-3 transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
        </button>
        {showAdvanced && (
          <div className="mt-2 space-y-3 p-3 bg-studio-panel/50 rounded-lg border border-studio-border/50">
            {/* Dimensions */}
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1">Width</label>
                <input
                  type="number"
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value))}
                  className="w-full bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs focus:border-studio-accent focus:outline-none"
                />
              </div>
              <div className="flex-1">
                <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1">Height</label>
                <input
                  type="number"
                  value={height}
                  onChange={(e) => setHeight(Number(e.target.value))}
                  className="w-full bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs focus:border-studio-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Negative Prompt */}
            <div>
              <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">
                Negative Prompt <span className="normal-case opacity-50">(optional)</span>
              </label>
              <input
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                className="w-full bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs text-studio-text focus:border-studio-accent focus:outline-none"
                placeholder="background, scenery, environment..."
              />
            </div>

            {/* Seed */}
            <div>
              <label className="block text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">
                Seed <span className="opacity-50">(optional)</span>
              </label>
              <div className="flex gap-1.5">
                <input
                  value={seed}
                  onChange={(e) => setSeed(e.target.value.replace(/[^0-9]/g, ""))}
                  className="flex-1 bg-studio-panel border border-studio-border rounded-lg px-2.5 py-1.5 text-xs focus:border-studio-accent focus:outline-none"
                  placeholder="Random"
                />
                <button
                  onClick={() => setSeed(String(Math.floor(Math.random() * 999999999)))}
                  className="px-2 rounded-lg bg-studio-panel border border-studio-border hover:border-studio-accent text-studio-muted hover:text-studio-accent transition-colors"
                  title="Randomize seed"
                >
                  <Dices className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Steps & CFG */}
            <StepsCfgControl
              steps={userSteps}
              cfg={userCfg}
              onStepsChange={(v) => {
                setUserSteps(v);
                if (v !== null) setUserCfg(v >= 16 ? 4.0 : 1.0);
              }}
              onCfgChange={setUserCfg}
            />
            <p className="text-[10px] text-studio-muted/70 -mt-1">
              Negative prompt only takes effect at CFG above 1.0 — at the default CFG 1.0 it is ignored.
            </p>

            {/* Resolution (megapixels) */}
            <MegapixelsControl
              megapixels={userMegapixels}
              onChange={setUserMegapixels}
              disabled={!currentDriver?.supports_megapixels}
            />

            {/* LoRAs */}
            {currentDriver?.supports_loras && (
              <div>
                <label className="flex items-center gap-1.5 text-[10px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5">
                  <Layers className="w-3 h-3" />
                  LoRAs
                </label>
                <LoRASelector selected={loras} onChange={setLoras} />
              </div>
            )}

            {/* Model Override */}
            <CheckpointOverride
              value={checkpointOverride}
              onChange={setCheckpointOverride}
            />
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex gap-2">
        <button
          onClick={handleGenerate}
          disabled={generating || !prompt.trim()}
          className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs rounded-lg font-medium transition-all hover:scale-[1.01] shadow-md shadow-studio-accent/20"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {generating ? (
            <span className="flex items-center gap-1.5">
              {status}
              <span className="text-[10px] opacity-70">({Math.floor(elapsedSeconds / 60)}:{(elapsedSeconds % 60).toString().padStart(2, "0")})</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              Generate
              <kbd className="hidden sm:inline text-[9px] px-1 py-0.5 rounded bg-white/10 border border-white/20">Ctrl+↵</kbd>
            </span>
          )}
        </button>
        <button
          onClick={handleReset}
          disabled={generating}
          className="flex items-center justify-center gap-1.5 px-3 py-2 bg-studio-panel hover:bg-studio-border disabled:opacity-40 text-studio-muted hover:text-studio-text text-xs rounded-lg font-medium transition-all border border-studio-border"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="mt-3 p-2 bg-studio-danger/10 border border-studio-danger/30 rounded-lg text-xs text-studio-danger">
          {error}
        </div>
      )}

      {/* Results */}
      {resultImages.length > 0 && (
        <div className="mt-4 animate-fade-in">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold">Results</h3>
            <button
              onClick={handleSaveAll}
              disabled={savingIndex !== null}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 text-white text-[11px] rounded-md font-medium transition-colors"
            >
              {savingIndex !== null ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
              Save All to Assets
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {resultImages.map((url, i) => (
              <div key={i} className="relative group rounded-lg overflow-hidden border border-studio-border">
                <img
                  src={url}
                  alt={`Result ${i + 1}`}
                  className="w-full cursor-zoom-in"
                  onClick={() => setLightboxUrl(url)}
                />
                <div className="absolute bottom-1.5 right-1.5 flex gap-1">
                  <button
                    onClick={() => handleSaveOne(i, url)}
                    disabled={savingIndex !== null || savedIndices.has(i)}
                    className="px-2 py-1 bg-black/70 backdrop-blur-sm text-white text-[10px] rounded-md opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-60 flex items-center gap-1"
                  >
                    {savedIndices.has(i) ? <Check className="w-2.5 h-2.5 text-green-400" /> : <Save className="w-2.5 h-2.5" />}
                    {savedIndices.has(i) ? "Saved" : "Save"}
                  </button>
                  <a
                    href={url}
                    download
                    className="px-2 py-1 bg-black/70 backdrop-blur-sm text-white text-[10px] rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Download className="w-2.5 h-2.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && createPortal(
        <div
          className="fixed inset-0 z-[200] bg-black flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full size"
            className="max-w-full max-h-full object-contain rounded-lg"
            onClick={(e) => e.stopPropagation()}
          />
          <a
            href={lightboxUrl}
            download
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-4 right-4 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors flex items-center gap-2 text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </a>
        </div>,
        document.body
      )}
    </div>
  );
}
