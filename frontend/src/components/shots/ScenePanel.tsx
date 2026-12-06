"use client";

import { useState, useEffect } from "react";
import { useStudioStore } from "@/lib/store";
import {
  fetchScenes, createScene, updateScene, deleteScene, deleteAllScenes,
  addSceneReferenceAsset, removeSceneReferenceAsset,
  updateSceneReferenceRetention, syncSceneRecipeToShots, buildSceneRing,
  fetchShots, type SceneResponse,
} from "@/lib/api";
import { STYLE_OPTIONS, ASPECT_RATIOS } from "@/lib/sceneDna";
import { Plus, Trash2, Film, Sun, Moon, Sunrise, Sunset, Building2, X, Layers, PanelLeftClose, PanelLeftOpen, Clapperboard, Copy, Check, Maximize2, RefreshCw } from "lucide-react";

const TIME_OF_DAY_ICONS: Record<string, any> = {
  dawn: Sunrise,
  morning: Sun,
  day: Sun,
  golden_hour: Sunset,
  dusk: Sunset,
  night: Moon,
  interior: Building2,
};

const MOODS = ["neutral", "tense", "joyful", "melancholic", "mysterious", "action", "romantic", "horror", "serene", "epic", "intimate", "ominous", "whimsical", "nostalgic", "triumphant", "chaotic"];
const TIMES = ["pre_dawn", "dawn", "morning", "midday", "afternoon", "day", "golden_hour", "dusk", "evening", "night", "midnight", "interior"];
const LIGHTINGS = [
  { value: "natural", label: "Natural" },
  { value: "low_key", label: "Low-Key" },
  { value: "high_key", label: "High-Key" },
  { value: "rembrandt", label: "Rembrandt" },
  { value: "split", label: "Split" },
  { value: "backlit", label: "Backlit" },
  { value: "practical", label: "Practical" },
  { value: "chiaroscuro", label: "Chiaroscuro" },
  { value: "golden_hour", label: "Golden Hour" },
  { value: "blue_hour", label: "Blue Hour" },
  { value: "neon", label: "Neon" },
  { value: "moonlight", label: "Moonlight" },
  { value: "candlelight", label: "Candlelight" },
  { value: "fluorescent", label: "Fluorescent" },
  { value: "volumetric", label: "Volumetric" },
  { value: "window_light", label: "Window Light" },
  { value: "screen_glow", label: "Screen Glow" },
  { value: "overcast", label: "Overcast" },
  { value: "spotlight", label: "Spotlight" },
];

export function ScenePanel({ projectId }: { projectId: string }) {
  const { scenes, setScenes, selectedSceneId, setSelectedSceneId, setShots } = useStudioStore();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [dragOverRecipe, setDragOverRecipe] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteArmed, setBulkDeleteArmed] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [copiedShotKey, setCopiedShotKey] = useState<string | null>(null);
  const [enlargedBreakdown, setEnlargedBreakdown] = useState<string | null>(null);

  // Whenever any ring is building, poll scene metadata so status/progress
  // surfaces without manual refresh — regardless of who started the build.
  useEffect(() => {
    const anyBuilding = scenes.some((s) => (s as any).angle_ring?.status === "building");
    if (!anyBuilding) return;
    const t = setInterval(async () => {
      try { setScenes(await fetchScenes(projectId)); } catch { /* transient */ }
    }, 12000);
    return () => clearInterval(t);
  }, [scenes, projectId, setScenes]);

  const refresh = async () => {
    const data = await fetchScenes(projectId);
    setScenes(data);
  };

  useEffect(() => { refresh(); }, [projectId]);

  // Close enlarged breakdown overlay on Escape
  useEffect(() => {
    if (!enlargedBreakdown) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEnlargedBreakdown(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [enlargedBreakdown]);

  const handleCopyBreakdownShot = async (sceneId: string, shotIdx: number, text: string) => {
    const key = `${sceneId}:${shotIdx}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShotKey(key);
      setTimeout(() => setCopiedShotKey((k) => (k === key ? null : k)), 1500);
    } catch (err) {
      console.error("Failed to copy breakdown text:", err);
    }
  };

  const [syncingSceneId, setSyncingSceneId] = useState<string | null>(null);
  const [ringSceneId, setRingSceneId] = useState<string | null>(null);
  const [ringViewSceneId, setRingViewSceneId] = useState<string | null>(null);
  const [ringLightbox, setRingLightbox] = useState<{ views: { deg: string; url: string }[]; index: number } | null>(null);
  // keyboard cycling for the ring lightbox
  useEffect(() => {
    if (!ringLightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRingLightbox(null);
      if (e.key === "ArrowRight") setRingLightbox((lb) => lb ? { ...lb, index: (lb.index + 1) % lb.views.length } : lb);
      if (e.key === "ArrowLeft") setRingLightbox((lb) => lb ? { ...lb, index: (lb.index - 1 + lb.views.length) % lb.views.length } : lb);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ringLightbox != null]);
  const handleBuildRing = async (sceneId: string) => {
    setRingSceneId(sceneId);
    try {
      await buildSceneRing(projectId, sceneId);
      // ring chain runs ~8min in the background — refresh periodically
      const poll = setInterval(async () => {
        const scenes = await fetchScenes(projectId);
        setScenes(scenes);
        const sc = scenes.find((s) => s.id === sceneId);
        const st = sc?.angle_ring?.status;
        if (st && st !== "building") {
          clearInterval(poll);
          setRingSceneId(null);
        }
      }, 15000);
    } catch (e) {
      console.error("Ring build failed:", e);
      setRingSceneId(null);
    }
  };

  const handleRetentionChange = async (sceneId: string, assetId: string, retention: string) => {
    try {
      await updateSceneReferenceRetention(projectId, sceneId, assetId, retention);
      await refresh();
    } catch (err) {
      console.error("Failed to update retention:", err);
    }
  };

  const handleSyncRecipe = async (sceneId: string) => {
    setSyncingSceneId(sceneId);
    try {
      await syncSceneRecipeToShots(projectId, sceneId);
      await refresh();
      const freshShots = await fetchShots(projectId);
      setShots(freshShots);
    } catch (err) {
      console.error("Failed to sync recipe to shots:", err);
    } finally {
      setSyncingSceneId(null);
    }
  };

  const [newStyle, setNewStyle] = useState("");
  const [newAspect, setNewAspect] = useState("16:9");
  const [newTime, setNewTime] = useState("day");
  const [newMood, setNewMood] = useState("neutral");
  const [newLighting, setNewLighting] = useState("natural");

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await createScene(
      projectId, newName, newDesc,
      { art_style: newStyle || undefined, aspect_ratio: newAspect },
      { time_of_day: newTime, mood: newMood, lighting: newLighting },
    );
    setNewName("");
    setNewDesc("");
    setShowCreate(false);
    await refresh();
  };

  const handleDeleteClick = (sceneId: string) => {
    setDeleteConfirm(sceneId);
    setDeleteArmed(false);
  };

  const handleDeleteConfirm = async (sceneId: string) => {
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    await deleteScene(projectId, sceneId);
    setDeleteConfirm(null);
    setDeleteArmed(false);
    if (selectedSceneId === sceneId) setSelectedSceneId(null);
    await refresh();
    // Refresh shots so the storyboard grid removes deleted shots
    const updatedShots = await fetchShots(projectId);
    setShots(updatedShots);
  };

  const handleDeleteCancel = () => {
    setDeleteConfirm(null);
    setDeleteArmed(false);
  };

  const handleBulkDelete = async () => {
    if (!bulkDeleteArmed) {
      setBulkDeleteArmed(true);
      return;
    }
    setBulkDeleting(true);
    try {
      await deleteAllScenes(projectId);
      setBulkDeleteOpen(false);
      setBulkDeleteArmed(false);
      setSelectedSceneId(null);
      await refresh();
      // Clear the storyboard
      setShots([]);
    } catch (err) {
      console.error("Failed to delete all scenes:", err);
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleBulkDeleteCancel = () => {
    setBulkDeleteOpen(false);
    setBulkDeleteArmed(false);
  };

  const selectedScene = scenes.find((s) => s.id === selectedSceneId);
  const recipeAssetIds = new Set((selectedScene?.reference_assets || []).map((a) => a.asset_id));

  const handleRemoveRecipeAsset = async (assetId: string) => {
    if (!selectedScene) return;
    try {
      await removeSceneReferenceAsset(projectId, selectedScene.id, assetId);
      await refresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to remove recipe asset");
    }
  };

  return (
    <div className={`border-r border-studio-border shrink-0 bg-studio-panel/30 transition-all duration-200 ${collapsed ? "w-10" : "w-64"} overflow-hidden`}>
      <div className="flex items-center justify-between p-2">
        {!collapsed && (
          <h2 className="text-xs font-semibold text-studio-muted uppercase tracking-wider">Scenes</h2>
        )}
        <div className="flex items-center gap-1">
          {!collapsed && (
            <>
              <button
                onClick={() => setShowCreate(!showCreate)}
                className="p-1.5 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
                title="New scene"
              >
                <Plus className="w-4 h-4" />
              </button>
              {scenes.length > 0 && (
                <button
                  onClick={() => { setBulkDeleteOpen(true); setBulkDeleteArmed(false); }}
                  className="p-1.5 rounded-lg hover:bg-studio-danger/20 text-studio-muted hover:text-studio-danger transition-colors"
                  title="Delete all scenes (discard entire screenplay)"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-1.5 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
            title={collapsed ? "Expand scenes" : "Collapse scenes"}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {collapsed ? (
        <div className="flex flex-col items-center gap-2 pt-2">
          <Film className="w-4 h-4 text-studio-muted/50" />
          {scenes.length > 0 && (
            <span className="text-[9px] text-studio-muted/50 vertical-text">{scenes.length}</span>
          )}
        </div>
      ) : (
        <div className="overflow-y-auto px-3 pb-3" style={{ maxHeight: "calc(100% - 48px)" }}>

      {bulkDeleteOpen && (
        <div className="mb-3 p-3 bg-studio-danger/10 border border-studio-danger/30 rounded-xl animate-fade-in space-y-2">
          <div className="flex items-start gap-2">
            <Trash2 className="w-4 h-4 text-studio-danger shrink-0 mt-0.5" />
            <div>
              <p className="text-[11px] font-semibold text-studio-danger">Delete all {scenes.length} scenes?</p>
              <p className="text-[10px] text-studio-muted mt-0.5 leading-relaxed">
                This permanently deletes every scene, all shots, storyboard frames, and video files in this project. This cannot be undone.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
              className={`flex-1 px-2 py-1.5 text-[10px] font-medium rounded-lg transition-all disabled:opacity-50 ${
                bulkDeleteArmed
                  ? "bg-studio-danger text-white hover:bg-red-600"
                  : "bg-studio-danger/20 text-studio-danger hover:bg-studio-danger/30 border border-studio-danger/40"
              }`}
            >
              {bulkDeleting ? "Deleting..." : bulkDeleteArmed ? "Click again to confirm deletion" : "Delete all scenes & shots"}
            </button>
            <button
              onClick={handleBulkDeleteCancel}
              className="px-2 py-1.5 text-[10px] font-medium rounded-lg bg-studio-panel hover:bg-studio-panelHover text-studio-muted border border-studio-border transition-all"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="mb-3 p-3 bg-studio-panel rounded-xl border border-studio-border animate-fade-in">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Scene name..."
            className="w-full bg-studio-bg border border-studio-border rounded-lg p-2 text-xs mb-2 focus:border-studio-accent focus:ring-2 focus:ring-studio-accent/20 focus:outline-none"
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
          />
          <textarea
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Description..."
            rows={2}
            className="w-full bg-studio-bg border border-studio-border rounded-lg p-2 text-xs mb-2 focus:border-studio-accent focus:ring-2 focus:ring-studio-accent/20 focus:outline-none resize-none"
          />
          <div className="flex gap-1.5 mb-2">
            <select value={newStyle} onChange={(e) => setNewStyle(e.target.value)}
              className="flex-1 bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none"
              title="Scene DNA — style inherited by every frame">
              {STYLE_OPTIONS.map((opt) => <option key={opt.label} value={opt.value}>{opt.label}</option>)}
            </select>
            <select value={newAspect} onChange={(e) => setNewAspect(e.target.value)}
              className="bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none"
              title="Scene DNA — aspect ratio inherited by every frame">
              {ASPECT_RATIOS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>
          </div>
          <div className="flex gap-1.5 mb-2">
            <select value={newTime} onChange={(e) => setNewTime(e.target.value)}
              className="flex-1 bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none capitalize"
              title="Time of day — graded into every frame">
              {TIMES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
            </select>
            <select value={newMood} onChange={(e) => setNewMood(e.target.value)}
              className="flex-1 bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none capitalize"
              title="Mood — atmospheric tone inherited by every frame">
              {MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={newLighting} onChange={(e) => setNewLighting(e.target.value)}
              className="flex-1 bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none"
              title="Lighting — lighting design inherited by every frame">
              {LIGHTINGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          </div>
          <button
            onClick={handleCreate}
            className="w-full py-1.5 bg-studio-accent hover:bg-studio-accentHover text-white text-xs font-medium rounded-lg transition-colors"
          >
            Create Scene
          </button>
        </div>
      )}

      <div className="space-y-2">
        {scenes.map((scene) => {
          const TimeIcon = TIME_OF_DAY_ICONS[scene.time_of_day] || Sun;
          const isSelected = selectedSceneId === scene.id;
          const breakdownCount = scene.script_breakdown?.length ?? 0;
          return (
            <div key={scene.id}>
              <div
                onClick={() => setSelectedSceneId(isSelected ? null : scene.id)}
                className={`group relative p-2.5 rounded-xl border cursor-pointer transition-all ${
                  isSelected
                    ? "border-studio-accent bg-studio-accent/10"
                    : "border-studio-border hover:border-studio-accent/40 hover:bg-studio-panel/50"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-studio-bg flex items-center justify-center shrink-0">
                    <TimeIcon className="w-4 h-4 text-studio-muted" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">{scene.name}</p>
                    <p className="text-[10px] text-studio-muted truncate">{scene.mood} · {scene.time_of_day}</p>
                    {(() => {
                      const ring = (scene as any).angle_ring;
                      const building = ring?.status === "building" || ringSceneId === scene.id;
                      const ready = ring?.status === "ready";
                      const canBuild = !!(scene as any).establishing_frame_path;
                      if (!ready && !building && !canBuild) return null;
                      return (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (building) return;
                            if (ready) { setRingViewSceneId(ringViewSceneId === scene.id ? null : scene.id); return; }
                            handleBuildRing(scene.id);
                          }}
                          disabled={building || !canBuild}
                          className={`mt-0.5 flex items-center gap-1 text-[10px] font-medium transition-colors ${
                            building ? "text-amber-400/80 cursor-wait"
                            : ready ? "text-emerald-400/90 hover:text-emerald-300"
                            : "text-studio-muted/70 hover:text-amber-400"
                          }`}
                          title={ready
                            ? "Angle ring ready — click to inspect the four canon views"
                            : building ? "Rendering the scene from 4 directions…"
                            : "Render this scene's environment from 4 directions — orbit shots reference the canon instead of improvising"}
                        >
                          <RefreshCw className={`w-2.5 h-2.5 ${building ? "animate-spin" : ""}`} />
                          {building ? "building ring…"
                            : ready ? `ring ✓${Object.keys(ring?.views || {}).length}/4`
                            : "build angle ring"}
                        </button>
                      );
                    })()}
                    {scene.defaults?.hero_cast_id && (
                      <p className="text-[10px] text-studio-accent/70 mt-0.5">Hero set</p>
                    )}
                    {breakdownCount > 0 && (
                      <p className="text-[10px] text-studio-muted/70 mt-0.5 flex items-center gap-1">
                        <Clapperboard className="w-2.5 h-2.5" />
                        {breakdownCount} script shot{breakdownCount === 1 ? "" : "s"}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDeleteClick(scene.id); }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-studio-danger/20 text-studio-danger transition-all"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {ringViewSceneId === scene.id && (scene as any).angle_ring?.views && (
                <div className="mt-2 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                  <div className="grid grid-cols-4 gap-1">
                    {["0", "90", "180", "270"].map((deg) => {
                      const url = (scene as any).angle_ring.views[deg];
                      return url ? (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => {
                            const views = ["0", "90", "180", "270"].filter((d) => (scene as any).angle_ring.views[d]).map((d) => ({ deg: d, url: (scene as any).angle_ring.views[d] }));
                            setRingLightbox({ views, index: views.findIndex((v) => v.deg === deg) });
                          }}
                          className="group/rv relative block rounded overflow-hidden border border-emerald-400/30 hover:border-emerald-400/70 transition-colors"
                          title={`${deg}° view — click to inspect`}
                        >
                          <img src={url} alt={`${deg}°`} className="w-full block aspect-video object-cover" />
                          <span className="absolute bottom-0 left-0 right-0 text-center text-[8px] font-bold text-emerald-300 bg-black/60">{deg}°</span>
                        </button>
                      ) : (
                        <div key={deg} className="aspect-video rounded border border-studio-border/50 flex items-center justify-center">
                          <span className="text-[8px] text-studio-muted/50">{deg}°</span>
                        </div>
                      );
                    })}
                  </div>
                  <button
                    onClick={() => { setRingViewSceneId(null); handleBuildRing(scene.id); }}
                    className="flex items-center gap-1 text-[9px] text-studio-muted/70 hover:text-amber-400 transition-colors"
                    title="Re-render all four views (use after changing the master) — takes ~8 minutes"
                  >
                    <RefreshCw className="w-2.5 h-2.5" /> rebuild ring
                  </button>
                </div>
              )}

              {deleteConfirm === scene.id && (
                <div className="mt-1 p-3 bg-studio-danger/10 border border-studio-danger/30 rounded-xl animate-fade-in space-y-2">
                  <div className="flex items-start gap-2">
                    <Trash2 className="w-4 h-4 text-studio-danger shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[11px] font-semibold text-studio-danger">Delete "{scene.name}"?</p>
                      <p className="text-[10px] text-studio-muted mt-0.5 leading-relaxed">
                        This will permanently delete the scene, all its shots, storyboard frames, and video files. This cannot be undone.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleDeleteConfirm(scene.id)}
                      className={`flex-1 px-2 py-1.5 text-[10px] font-medium rounded-lg transition-all ${
                        deleteArmed
                          ? "bg-studio-danger text-white hover:bg-red-600"
                          : "bg-studio-danger/20 text-studio-danger hover:bg-studio-danger/30 border border-studio-danger/40"
                      }`}
                    >
                      {deleteArmed ? "Click again to confirm deletion" : "Delete scene & all shots"}
                    </button>
                    <button
                      onClick={handleDeleteCancel}
                      className="px-2 py-1.5 text-[10px] font-medium rounded-lg bg-studio-panel hover:bg-studio-panelHover text-studio-muted border border-studio-border transition-all"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {isSelected && (
                <div className="mt-1 ml-2 p-3 bg-studio-panel rounded-xl border border-studio-border/50 animate-fade-in space-y-3">
                  {/* Scene DNA — style + aspect inherited by every frame in the scene */}
                  <div>
                    <label className="text-[10px] text-studio-muted uppercase tracking-wider flex items-center gap-1 mb-1.5">
                      Scene DNA
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        value={(scene.defaults as any)?.art_style || ""}
                        onChange={async (e) => {
                          await updateScene(projectId, scene.id, { defaults: { ...(scene.defaults as any), art_style: e.target.value || undefined } });
                          await refresh();
                        }}
                        className="flex-1 bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none"
                        title="Style inherited by every frame in this scene"
                      >
                        {STYLE_OPTIONS.map((opt) => <option key={opt.label} value={opt.value}>{opt.label}</option>)}
                      </select>
                      <select
                        value={(scene.defaults as any)?.aspect_ratio || "16:9"}
                        onChange={async (e) => {
                          await updateScene(projectId, scene.id, { defaults: { ...(scene.defaults as any), aspect_ratio: e.target.value } });
                          await refresh();
                        }}
                        className="bg-studio-bg border border-studio-border rounded-lg px-1.5 py-1 text-[10px] focus:border-studio-accent focus:outline-none"
                        title="Aspect ratio inherited by every frame"
                      >
                        {ASPECT_RATIOS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                    </div>
                  </div>
                  {/* Recipe Assets - drag and drop */}
                  <div>
                    <label className="text-[10px] text-studio-muted uppercase tracking-wider flex items-center gap-1 mb-1.5">
                      <Layers className="w-3 h-3" /> Recipe Assets
                    </label>
                    <div
                      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setDragOverRecipe(true); }}
                      onDragLeave={() => setDragOverRecipe(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverRecipe(false);
                        try {
                          const data = JSON.parse(e.dataTransfer.getData("application/json"));
                          if (data.id && !recipeAssetIds.has(data.id)) {
                            addSceneReferenceAsset(projectId, scene.id, {
                              asset_id: data.id,
                              asset_type: data.type,
                              asset_name: data.name,
                              image_path: data.primary_image || null,
                            }).then(refresh);
                          }
                        } catch {}
                      }}
                      className={`min-h-[60px] rounded-lg border-2 border-dashed p-2 transition-all ${
                        dragOverRecipe
                          ? "border-studio-accent bg-studio-accent/10"
                          : "border-studio-border bg-studio-bg/50"
                      }`}
                    >
                      {(scene.reference_assets || []).length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            {(scene.reference_assets || []).map((ref) => {
                              const retention = ref.retention || "fully_preserved";
                              return (
                                <div key={ref.asset_id} className="group flex flex-col bg-studio-bg rounded-lg border border-studio-border text-[10px] overflow-hidden">
                                  <div className="flex items-center gap-1 px-1.5 py-1">
                                    {ref.image_path && <img src={ref.image_path} alt="" className="w-6 h-6 rounded object-cover shrink-0" />}
                                    <span className="truncate flex-1">{ref.asset_name}</span>
                                    <span className="text-[8px] text-studio-muted capitalize shrink-0">{ref.asset_type}</span>
                                  </div>
                                  <div className="flex items-center gap-1 px-1.5 pb-1">
                                    <select
                                      value={retention}
                                      onChange={(e) => handleRetentionChange(scene.id, ref.asset_id, e.target.value)}
                                      className="text-[9px] px-1.5 py-1 bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors border border-studio-border rounded cursor-pointer focus:outline-none flex-1 min-w-0"
                                      title="How closely the AI should follow this reference"
                                    >
                                      <option value="fully_preserved">Full keep</option>
                                      <option value="partially_preserved">Partial</option>
                                      <option value="attribute_transfer">Transfer</option>
                                      <option value="weak_reference">Weak ref</option>
                                    </select>
                                    <button
                                      onClick={() => handleRemoveRecipeAsset(ref.asset_id)}
                                      className="p-1 rounded bg-red-500/20 hover:bg-red-500/40 text-red-400 transition-all shrink-0"
                                      title="Remove from recipe"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          {/* Sync to shots button */}
                          <button
                            onClick={() => handleSyncRecipe(scene.id)}
                            disabled={syncingSceneId === scene.id}
                            className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-medium rounded-lg bg-studio-accent/10 border border-studio-accent/30 text-studio-accent hover:bg-studio-accent/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors w-full justify-center"
                            title="Update all existing shots in this scene with the current recipe (including retention levels)"
                          >
                            <RefreshCw className={`w-3 h-3 ${syncingSceneId === scene.id ? "animate-spin" : ""}`} />
                            {syncingSceneId === scene.id ? "Syncing..." : "Sync recipe to shots"}
                          </button>

                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-3 text-center">
                          <Layers className={`w-5 h-5 mb-1 ${dragOverRecipe ? "text-studio-accent" : "text-studio-muted/40"}`} />
                          <p className={`text-[10px] ${dragOverRecipe ? "text-studio-accent" : "text-studio-muted"}`}>
                            {dragOverRecipe ? "Drop to add to recipe" : "Drag assets here to build the recipe"}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] text-studio-muted uppercase tracking-wider mb-1 block">Time of Day</label>
                    <select
                      value={scene.time_of_day || "day"}
                      onChange={(e) => updateScene(projectId, scene.id, { time_of_day: e.target.value }).then(refresh)}
                      className="w-full bg-studio-bg border border-studio-border rounded-lg px-2 py-1 text-[10px] capitalize focus:border-studio-accent focus:outline-none"
                    >
                      {TIMES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-studio-muted uppercase tracking-wider mb-1 block">Mood</label>
                    <select
                      value={scene.mood || "neutral"}
                      onChange={(e) => updateScene(projectId, scene.id, { mood: e.target.value }).then(refresh)}
                      className="w-full bg-studio-bg border border-studio-border rounded-lg px-2 py-1 text-[10px] capitalize focus:border-studio-accent focus:outline-none"
                    >
                      {MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-studio-muted uppercase tracking-wider mb-1 block">Lighting</label>
                    <select
                      value={scene.lighting || "natural"}
                      onChange={(e) => updateScene(projectId, scene.id, { lighting: e.target.value }).then(refresh)}
                      className="w-full bg-studio-bg border border-studio-border rounded-lg px-2 py-1 text-[10px] focus:border-studio-accent focus:outline-none"
                    >
                      {LIGHTINGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                    </select>
                  </div>

                  {/* Screenplay Breakdown — reference for manually building shots */}
                  {(scene.script_breakdown?.length ?? 0) > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[10px] text-studio-muted uppercase tracking-wider flex items-center gap-1">
                          <Clapperboard className="w-3 h-3" /> Screenplay Breakdown
                        </label>
                        <button
                          onClick={() => setEnlargedBreakdown(scene.id)}
                          className="p-0.5 rounded hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
                          title="Enlarge breakdown for reading"
                        >
                          <Maximize2 className="w-3 h-3" />
                        </button>
                      </div>
                      <p className="text-[9px] text-studio-muted/60 mb-2 leading-relaxed">
                        Reference from the imported script. Copy any shot's text into a new shot's description.
                      </p>
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {scene.script_breakdown!.map((bd, bdIdx) => {
                          const copyKey = `${scene.id}:${bdIdx}`;
                          const isCopied = copiedShotKey === copyKey;
                          const blocks = bd.dialogue_blocks ?? [];
                          const copyText = [
                            bd.action,
                            ...blocks.map((b) =>
                              b.parenthetical
                                ? `${b.character}\n(${b.parenthetical})\n${b.text}`
                                : `${b.character}\n${b.text}`
                            ),
                            bd.transition,
                          ].filter(Boolean).join("\n\n") || bd.description || bd.name;
                          return (
                            <div key={bdIdx} className="group/bd rounded-lg bg-studio-bg border border-studio-border p-2.5 font-mono">
                              <div className="flex items-center gap-1.5 mb-1.5">
                                <span className="text-[8px] px-1 py-0.5 rounded bg-studio-accent/10 text-studio-accent uppercase tracking-wide shrink-0">
                                  {bd.shot_type.replace(/_/g, " ")}
                                </span>
                                <span className="text-[10px] font-bold text-studio-text uppercase tracking-wide truncate flex-1">{bd.name}</span>
                                <button
                                  onClick={() => handleCopyBreakdownShot(scene.id, bdIdx, copyText)}
                                  className="p-0.5 rounded hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors shrink-0"
                                  title="Copy shot text to clipboard"
                                >
                                  {isCopied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
                                </button>
                              </div>
                              {/* Action — each paragraph on its own line, screenplay spacing */}
                              {(bd.action_lines?.length ?? 0) > 0 ? (
                                <div className="space-y-1 mb-1.5">
                                  {bd.action_lines!.map((line, li) => (
                                    <p key={li} className="text-[10px] text-studio-text/90 leading-relaxed">{line}</p>
                                  ))}
                                </div>
                              ) : bd.action && (
                                <p className="text-[10px] text-studio-text/90 leading-relaxed mb-1.5">{bd.action}</p>
                              )}
                              {/* Dialogue blocks — screenplay indented format */}
                              {blocks.length > 0 ? (
                                <div className="space-y-1.5">
                                  {blocks.map((b, bi) => (
                                    <div key={bi}>
                                      <p className="text-[10px] font-bold text-studio-text uppercase tracking-wide pl-8">{b.character}</p>
                                      {b.parenthetical && (
                                        <p className="text-[9px] text-studio-muted italic pl-6 -mt-0.5">({b.parenthetical})</p>
                                      )}
                                      <p className="text-[10px] text-studio-text/80 leading-relaxed pl-5 pr-2">{b.text}</p>
                                    </div>
                                  ))}
                                </div>
                              ) : bd.dialogue && (
                                <p className="text-[10px] text-studio-text/80 leading-relaxed whitespace-pre-line">{bd.dialogue}</p>
                              )}
                              {/* Transition — uppercase, right-aligned */}
                              {bd.transition && (
                                <p className="text-[10px] font-bold text-studio-text uppercase tracking-wide text-right mt-1.5">{bd.transition}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {scenes.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="w-12 h-12 rounded-full bg-studio-border/50 flex items-center justify-center mb-3">
              <Film className="w-6 h-6 text-studio-muted/50" />
            </div>
            <p className="text-xs text-studio-muted">No scenes yet</p>
            <p className="text-xs text-studio-muted/50 mt-1">Create a scene to group shots</p>
          </div>
        )}
        </div>
        </div>
      )}

      {/* Enlarged Screenplay Breakdown — fullscreen reading overlay */}
      {enlargedBreakdown && (() => {
        const scene = scenes.find((s) => s.id === enlargedBreakdown);
        if (!scene || !scene.script_breakdown?.length) return null;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
            onClick={() => setEnlargedBreakdown(null)}
          >
            <div
              className="bg-studio-panel border border-studio-border rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b border-studio-border">
                <div className="flex items-center gap-2">
                  <Clapperboard className="w-4 h-4 text-studio-accent" />
                  <div>
                    <h3 className="text-sm font-semibold text-studio-text">{scene.name}</h3>
                    <p className="text-[10px] text-studio-muted">Screenplay Breakdown · {scene.script_breakdown.length} shots</p>
                  </div>
                </div>
                <button
                  onClick={() => setEnlargedBreakdown(null)}
                  className="p-1.5 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-text transition-colors"
                  title="Close (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {/* Body — larger screenplay-formatted text */}
              <div className="flex-1 overflow-y-auto p-6 space-y-4 font-mono">
                {scene.script_breakdown.map((bd, bdIdx) => {
                  const copyKey = `${scene.id}:${bdIdx}`;
                  const isCopied = copiedShotKey === copyKey;
                  const blocks = bd.dialogue_blocks ?? [];
                  const copyText = [
                    bd.action,
                    ...blocks.map((b) =>
                      b.parenthetical
                        ? `${b.character}\n(${b.parenthetical})\n${b.text}`
                        : `${b.character}\n${b.text}`
                    ),
                    bd.transition,
                  ].filter(Boolean).join("\n\n") || bd.description || bd.name;
                  return (
                    <div key={bdIdx} className="group/bd rounded-xl bg-studio-bg border border-studio-border p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-studio-accent/10 text-studio-accent uppercase tracking-wide shrink-0">
                          {bd.shot_type.replace(/_/g, " ")}
                        </span>
                        <span className="text-sm font-bold text-studio-text uppercase tracking-wide truncate flex-1">{bd.name}</span>
                        <button
                          onClick={() => handleCopyBreakdownShot(scene.id, bdIdx, copyText)}
                          className="p-1 rounded hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors shrink-0"
                          title="Copy shot text to clipboard"
                        >
                          {isCopied ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                      {/* Action */}
                      {(bd.action_lines?.length ?? 0) > 0 ? (
                        <div className="space-y-2 mb-2">
                          {bd.action_lines!.map((line, li) => (
                            <p key={li} className="text-sm text-studio-text/90 leading-relaxed">{line}</p>
                          ))}
                        </div>
                      ) : bd.action && (
                        <p className="text-sm text-studio-text/90 leading-relaxed mb-2">{bd.action}</p>
                      )}
                      {/* Dialogue */}
                      {blocks.length > 0 ? (
                        <div className="space-y-3">
                          {blocks.map((b, bi) => (
                            <div key={bi}>
                              <p className="text-sm font-bold text-studio-text uppercase tracking-wide pl-16">{b.character}</p>
                              {b.parenthetical && (
                                <p className="text-xs text-studio-muted italic pl-12 -mt-0.5">({b.parenthetical})</p>
                              )}
                              <p className="text-sm text-studio-text/80 leading-relaxed pl-10 pr-4">{b.text}</p>
                            </div>
                          ))}
                        </div>
                      ) : bd.dialogue && (
                        <p className="text-sm text-studio-text/80 leading-relaxed whitespace-pre-line">{bd.dialogue}</p>
                      )}
                      {/* Transition */}
                      {bd.transition && (
                        <p className="text-sm font-bold text-studio-text uppercase tracking-wide text-right mt-3">{bd.transition}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
    {ringLightbox && (
      <div
        className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center"
        onClick={() => setRingLightbox(null)}
      >
        {/* prev */}
        <button
          type="button"
          className="absolute left-6 z-10 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/25 text-white text-lg font-bold transition-colors"
          onClick={(e) => { e.stopPropagation(); setRingLightbox((lb) => lb ? { ...lb, index: (lb.index - 1 + lb.views.length) % lb.views.length } : lb); }}
        >‹</button>
        <div className="max-w-[80vw] max-h-[85vh] flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <img
            src={ringLightbox.views[ringLightbox.index].url}
            alt={`Ring view ${ringLightbox.views[ringLightbox.index].deg}°`}
            className="max-w-full max-h-[78vh] rounded-lg border border-emerald-400/40 shadow-2xl object-contain"
          />
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-emerald-300">{ringLightbox.views[ringLightbox.index].deg}°</span>
            <div className="flex gap-1.5">
              {ringLightbox.views.map((v, i) => (
                <button
                  key={v.deg}
                  type="button"
                  onClick={() => setRingLightbox((lb) => lb ? { ...lb, index: i } : lb)}
                  className={`w-2 h-2 rounded-full transition-colors ${i === ringLightbox.index ? "bg-emerald-400" : "bg-white/30 hover:bg-white/60"}`}
                />
              ))}
            </div>
            <span className="text-[10px] text-white/50">← → cycle · esc close</span>
          </div>
        </div>
        {/* next */}
        <button
          type="button"
          className="absolute right-6 z-10 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/25 text-white text-lg font-bold transition-colors"
          onClick={(e) => { e.stopPropagation(); setRingLightbox((lb) => lb ? { ...lb, index: (lb.index + 1) % lb.views.length } : lb); }}
        >›</button>
      </div>
    )}
    </div>
  );
}
