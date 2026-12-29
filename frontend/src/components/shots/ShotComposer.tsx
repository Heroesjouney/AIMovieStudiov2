"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useStudioStore } from "@/lib/store";
import {
  fetchShots, deleteShot, reorderShots, createShot,
  generateShotFrame, checkShotFrameStatus, updateShot,
  fetchScenes,
  type ShotResponse,
} from "@/lib/api";
import { ScenePanel } from "./ScenePanel";
import { confirmDialog, toast } from "@/lib/feedback";
import { ShotCreatePanel } from "./ShotCreatePanel";
import {
  Plus, Trash2, Clapperboard, GripVertical, Camera, Layers,
  Loader2, RefreshCw, Copy,
} from "lucide-react";
import { useGenerationPolling } from "@/lib/useGenerationPolling";
import { type PreviousShotAngle } from "./CameraAngleWidget";

export function ShotComposer({ projectId }: { projectId: string }) {
  const {
    shots, setShots, selectedShotId, setSelectedShotId, selectedSceneId,
    scenes, setScenes, imageDrivers, selectedStoryboardDriver,
    assets,
  } = useStudioStore();

  const [showCreate, setShowCreate] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);

  // Drag-and-drop state
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const reorderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const regenPoll = useGenerationPolling();
  const submissionRef = useRef(false);

  const refresh = useCallback(async () => {
    const [shotData, sceneData] = await Promise.all([
      fetchShots(projectId, selectedSceneId || undefined),
      fetchScenes(projectId),
    ]);
    setShots(shotData);
    setScenes(sceneData);
  }, [projectId, selectedSceneId, setShots, setScenes]);

  const load = useCallback(() => {
    refresh().catch((err) => toast.error("Couldn’t load the storyboard", err, { label: "Try Again", onClick: () => load() }));
  }, [refresh]);

  useEffect(() => { load(); }, [load]);

  // Sort shots by sequence_order, filtering out hidden shots
  const sortedShots = [...shots]
    .filter((s: any) => !s.hidden)
    .sort((a, b) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0));
  const selectedScene = scenes.find((s) => s.id === selectedSceneId);
  const sceneRecipeCount = (selectedScene?.reference_assets || []).length;
  const isFirstShotInScene = !!selectedSceneId && !selectedScene?.establishing_frame_path;

  // Last generated frame in scene for reference
  const lastSceneFrame = selectedSceneId
    ? sortedShots
        .filter((s) => s.scene_id === selectedSceneId && s.frame_image_path)
        .sort((a, b) => (b.sequence_order ?? 0) - (a.sequence_order ?? 0))[0]
    : null;
  const referenceFrameUrl = selectedScene?.establishing_frame_path || lastSceneFrame?.frame_image_path;

  // Camera angles for 180° rule and coverage
  const sceneShotsWithAngles = selectedSceneId
    ? sortedShots
        .filter((s) => s.scene_id === selectedSceneId && s.generation_recipe?.params?.horizontal_angle != null)
        .sort((a, b) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0))
    : [];
  const lastShotAngle = sceneShotsWithAngles.length > 0
    ? sceneShotsWithAngles[sceneShotsWithAngles.length - 1].generation_recipe.params.horizontal_angle
    : null;

  const widgetPreviousShots: PreviousShotAngle[] = sceneShotsWithAngles.map((s, i) => ({
    horizontalAngle: s.generation_recipe.params.horizontal_angle,
    verticalAngle: s.generation_recipe.params.vertical_angle ?? 0,
    zoom: s.generation_recipe.params.zoom ?? 5,
    label: `S${i + 1}`,
  }));

  const actionAxisAngle = sceneShotsWithAngles.length > 0
    ? sceneShotsWithAngles[0].generation_recipe.params.horizontal_angle
    : undefined;

  const sceneRecipeAssetIds = new Set((selectedScene?.reference_assets || []).map((a: any) => a.asset_id));

  const [busyShotId, setBusyShotId] = useState<string | null>(null);

  const handleDuplicate = async (shot: ShotResponse) => {
    if (busyShotId) return;
    setBusyShotId(shot.id);
    try {
      const dup = await createShot(projectId, `${shot.name} (copy)`, shot.description || "", shot.scene_id || undefined, shot.shot_type);
      if (shot.frame_image_path) {
        await updateShot(projectId, dup.id, {
          frame_image_path: shot.frame_image_path,
          status: shot.status,
          generation_recipe: shot.generation_recipe,
          assets: shot.assets,
        });
      }
      await refresh();
    } catch (err) {
      toast.error(`Couldn’t duplicate “${shot.name}”`, err);
    } finally {
      setBusyShotId(null);
    }
  };

  const handleDelete = async (shot: ShotResponse) => {
    if (!(await confirmDialog({ title: `Delete “${shot.name}”?`, body: "The shot, its frame and its video takes are removed. This can’t be undone.", confirmLabel: "Delete Shot", danger: true }))) return;
    setBusyShotId(shot.id);
    try {
      await deleteShot(projectId, shot.id);
      if (selectedShotId === shot.id) setSelectedShotId(null);
      await refresh();
    } catch (err) {
      toast.error(`Couldn’t delete “${shot.name}”`, err);
    } finally {
      setBusyShotId(null);
    }
  };

  const handleRegenerate = async (shot: ShotResponse) => {
    if (submissionRef.current || regenPoll.isRunning) return;
    submissionRef.current = true;
    setRegeneratingId(shot.id);
    regenPoll.setError(null);
    const recipe = shot.generation_recipe;
    const prompt = recipe?.params?.user_prompt ?? (shot.description || recipe?.resolved_prompt || shot.name);
    const recipeWidth = recipe?.params?.width || 1344;
    const recipeHeight = recipe?.params?.height || 768;
    const recipeSeed = recipe?.seed;
    const recipeNegative = recipe?.resolved_negative_prompt;
    const recipeDenoise = recipe?.denoise;
    const recipeCfg = recipe?.params?.cfg;
    const recipeSteps = recipe?.params?.steps;
    const recipeHAngle = recipe?.params?.horizontal_angle;
    const recipeVAngle = recipe?.params?.vertical_angle;
    const recipeZoom = recipe?.params?.zoom;
    const recipePreset = recipe?.params?.composition_preset;
    const recipeRefPaths = recipe?.params?.linked_reference_paths ?? recipe?.reference_paths;
    const recipeLoras = recipe?.params?.loras;

    try {
      const extraParams: Record<string, any> = {};
      if (recipeLoras && recipeLoras.length > 0) extraParams.loras = recipeLoras;
      if (recipe?.params?.checkpoint_override) extraParams.checkpoint_override = recipe.params.checkpoint_override;
      if (recipe?.params?.megapixels != null) extraParams.megapixels = recipe.params.megapixels;

      const resp = await generateShotFrame(
        shot.id, prompt, selectedStoryboardDriver,
        recipeNegative || undefined,
        recipeWidth, recipeHeight,
        recipeSeed,
        (recipeRefPaths && recipeRefPaths.length > 0) ? recipeRefPaths : undefined,
        recipeDenoise, recipeCfg, recipeSteps,
        recipeHAngle, recipeVAngle, recipeZoom, recipePreset,
        Object.keys(extraParams).length > 0 ? extraParams : undefined,
        recipe?.params?.prompt_override || undefined,
      );
      if (resp.status === "failed") {
        regenPoll.setError(resp.error_message || "Failed to regenerate shot");
        setRegeneratingId(null);
        return;
      }

      useStudioStore.getState().addActiveFrameJob({
        job_id: resp.job_id, model_id: selectedStoryboardDriver, shot_id: shot.id, on_complete: "refresh_composer",
      });

      regenPoll.startPolling(
        () => checkShotFrameStatus(resp.job_id, selectedStoryboardDriver),
        async (st) => {
          const framePath = st.image_urls?.[0] || "";
          await updateShot(projectId, shot.id, {
            frame_image_path: framePath,
            status: "frame_generated",
          });
          setRegeneratingId(null);
          await refresh();
        },
        { intervalMs: 3000, jobId: resp.job_id }
      );
    } catch (err) {
      regenPoll.setError(err instanceof Error ? err.message : "Failed to regenerate shot");
      setRegeneratingId(null);
    } finally {
      submissionRef.current = false;
    }
  };

  // Reset regeneratingId if the poll errors out
  useEffect(() => {
    if (regenPoll.error) setRegeneratingId(null);
  }, [regenPoll.error]);

  // --- Drag and drop ---
  const handleDragStart = (e: React.DragEvent, shotId: string) => {
    setDraggedId(shotId); setIsDragging(true);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", shotId);
  };
  const handleDragEnd = () => { setDraggedId(null); setDragOverId(null); setIsDragging(false); };
  const handleDragOver = (e: React.DragEvent, shotId: string) => {
    e.preventDefault(); e.dataTransfer.dropEffect = "move";
    if (shotId !== draggedId) setDragOverId(shotId);
  };
  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) { setDraggedId(null); setDragOverId(null); setIsDragging(false); return; }
    const newOrder = sortedShots.map((s) => s.id);
    const fromIdx = newOrder.indexOf(draggedId);
    const toIdx = newOrder.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    newOrder.splice(fromIdx, 1); newOrder.splice(toIdx, 0, draggedId);
    const shotMap = new Map(sortedShots.map((s) => [s.id, s]));
    const reordered = newOrder.map((id, idx) => ({ ...shotMap.get(id)!, sequence_order: idx }));
    setShots(reordered);
    setDraggedId(null); setDragOverId(null); setIsDragging(false);
    if (reorderTimerRef.current) clearTimeout(reorderTimerRef.current);
    reorderTimerRef.current = setTimeout(async () => {
      try {
        await reorderShots(projectId, newOrder);
        await refresh();
      } catch (err) {
        toast.error("The new shot order wasn’t saved", err);
        load(); // show the order the server actually has
      }
    }, 500);
  };

  useEffect(() => { return () => { if (reorderTimerRef.current) clearTimeout(reorderTimerRef.current); }; }, []);

  return (
    <div className="flex h-full">
      <ScenePanel projectId={projectId} />

      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-auto p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold">
                Storyboard{selectedSceneId ? "" : " — All Scenes"}
              </h2>
              <p className="text-xs text-studio-muted mt-0.5">
                {sortedShots.length} shot{sortedShots.length !== 1 ? "s" : ""} {sortedShots.length > 1 ? "· Drag to reorder" : ""}
              </p>
            </div>
            <button
              onClick={() => setShowCreate(!showCreate)}
              className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-studio-accent hover:bg-studio-accentHover text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              New Shot
            </button>
          </div>

          {regenPoll.error && (
            <p role="alert" className="mb-4 rounded-lg bg-studio-danger/10 p-3 text-xs text-studio-danger">{regenPoll.error}</p>
          )}
          {showCreate && !selectedSceneId && (
            <div role="status" className="mb-4 p-3 bg-yellow-500/10 border border-yellow-500/30 rounded-xl text-xs text-yellow-300">
              {scenes.length === 0
                ? "Create a scene first: press + in the Scenes panel. Shots take their characters, location and first frame from it."
                : "Select a scene in the Scenes panel. Shots take their characters, location and first frame from it."}
            </div>
          )}
          {showCreate && selectedSceneId && (
            <ShotCreatePanel
              projectId={projectId}
              selectedSceneId={selectedSceneId}
              isFirstShotInScene={isFirstShotInScene}
              sceneRecipeCount={sceneRecipeCount}
              referenceFrameUrl={referenceFrameUrl || undefined}
              widgetPreviousShots={widgetPreviousShots}
              actionAxisAngle={actionAxisAngle}
              lastShotAngle={lastShotAngle}
              sortedShots={sortedShots}
              assets={assets}
              sceneRecipeAssetIds={sceneRecipeAssetIds}
              onClose={() => setShowCreate(false)}
              onRefresh={refresh}
            />
          )}

          {/* Grid of shot cards */}
          {sortedShots.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
              {sortedShots.map((shot, idx) => {
                const shotScene = scenes.find((s) => s.id === shot.scene_id);
                return (
                <div
                  key={shot.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, shot.id)}
                  onDragEnd={handleDragEnd}
                  onDragOver={(e) => handleDragOver(e, shot.id)}
                  onDragLeave={() => setDragOverId(null)}
                  onDrop={(e) => handleDrop(e, shot.id)}
                  onClick={() => {
                    const newId = selectedShotId === shot.id ? null : shot.id;
                    setSelectedShotId(newId);
                    if (newId) useStudioStore.getState().setActiveInspector("shot");
                  }}
                  className={`group relative rounded-xl border cursor-pointer transition-all overflow-hidden ${
                    selectedShotId === shot.id
                      ? "border-studio-accent ring-2 ring-studio-accent/20"
                      : dragOverId === shot.id
                        ? "border-studio-accent border-dashed"
                        : "border-studio-border hover:border-studio-accent/40"
                  } ${draggedId === shot.id ? "opacity-40" : ""} ${isDragging ? "cursor-grabbing" : ""}`}
                >
                  <div className="absolute top-1.5 left-1.5 z-10 p-1 rounded bg-black/40 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing">
                    <GripVertical className="w-3 h-3 text-white" />
                  </div>
                  <div className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded text-[11px] font-bold bg-black/60 backdrop-blur-sm text-white">
                    #{idx + 1}
                  </div>

                  <div
                    className="bg-studio-panel flex items-center justify-center overflow-hidden relative"
                    style={{ aspectRatio: shot.generation_recipe?.params?.width && shot.generation_recipe?.params?.height
                      ? `${shot.generation_recipe.params.width} / ${shot.generation_recipe.params.height}`
                      : "16 / 9" }}
                  >
                    {shot.frame_image_path ? (
                      <img src={shot.frame_image_path} alt={shot.name} className="w-full h-full object-contain" />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-studio-muted">
                        <Clapperboard aria-hidden className="w-5 h-5 opacity-60" />
                        <span className="text-[11px]">No frame</span>
                      </div>
                    )}
                    {shot.frame_image_path && (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleRegenerate(shot); }}
                        disabled={regeneratingId === shot.id}
                        className="absolute bottom-1.5 left-1.5 z-10 p-1.5 rounded-lg bg-black/60 backdrop-blur-sm opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-studio-accent text-white transition-all disabled:opacity-100"
                        title="Regenerate frame"
                      >
                        {regeneratingId === shot.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                      </button>
                    )}
                  </div>

                  <div className="p-2 bg-studio-panel/80">
                    <div className="flex items-center justify-between gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedShotId(shot.id);
                          useStudioStore.getState().setActiveInspector("shot");
                        }}
                        title={shot.name}
                        aria-pressed={selectedShotId === shot.id}
                        className="text-xs font-medium truncate flex-1 text-left"
                      >
                        {shot.name}
                      </button>
                      <span className={`text-[10px] px-1 py-0.5 rounded-full shrink-0 ${
                        shot.status === "frame_generated" ? "bg-studio-success/20 text-studio-success" : "bg-studio-border text-studio-muted"
                      }`}>
                        {shot.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] text-studio-muted">{shot.shot_type}</span>
                      {!selectedSceneId && shotScene && (
                        <span className="text-[10px] text-studio-accent/70 truncate">{shotScene.name}</span>
                      )}
                      {Object.keys(shot.angle_images || {}).length > 0 && (
                        <span className="flex items-center gap-0.5 text-[11px] text-studio-accent">
                          <Camera className="w-2.5 h-2.5" />
                          {Object.keys(shot.angle_images).length}
                        </span>
                      )}
                      {(shot.assets || []).length > 0 && (
                        <span className="flex items-center gap-0.5 text-[11px] text-studio-muted">
                          <Layers className="w-2.5 h-2.5" />
                          {(shot.assets || []).length}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="absolute top-8 right-1.5 z-10 flex flex-col gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDuplicate(shot); }}
                      disabled={busyShotId === shot.id}
                      className="p-1.5 rounded-lg bg-black/70 hover:bg-studio-accent text-white transition-colors disabled:opacity-60"
                      title="Duplicate shot"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(shot); }}
                      disabled={busyShotId === shot.id}
                      className="p-1.5 rounded-lg bg-black/70 hover:bg-studio-danger text-white transition-colors disabled:opacity-60"
                      title="Delete shot"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );})}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 rounded-2xl bg-studio-panel border border-studio-border flex items-center justify-center mx-auto mb-4">
                <Clapperboard className="w-8 h-8 text-studio-muted/50" />
              </div>
              <p className="text-sm text-studio-muted">No shots yet</p>
              <p className="text-xs text-studio-muted mt-1 mb-4">{scenes.length === 0 ? "Create a scene first, then add shots to it" : !selectedSceneId ? "Select a scene to add its first shot" : "Create your first shot to start the storyboard"}</p>
              <button
                onClick={() => setShowCreate(true)}
                disabled={!selectedSceneId}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-studio-accent hover:bg-studio-accentHover text-white transition-colors disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                New Shot
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
