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
import { ShotCreatePanel } from "./ShotCreatePanel";
import {
  Plus, Trash2, Clapperboard, GripVertical, Camera, Layers,
  Loader2, RefreshCw, Copy, GitBranch,
} from "lucide-react";
import { useGenerationPolling } from "@/lib/useGenerationPolling";
import { type PreviousShotAngle } from "./CameraAngleWidget";

export function ShotComposer({ projectId }: { projectId: string }) {
  const {
    shots, setShots, selectedShotId, setSelectedShotId, selectedSceneId,
    scenes, setScenes, imageDrivers,
    assets, activeFrameJobs,
  } = useStudioStore();

  const [showCreate, setShowCreate] = useState(false);
  const [anchorShotId, setAnchorShotId] = useState<string | null>(null);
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

  useEffect(() => { refresh(); }, [projectId, selectedSceneId]);

  // Sort shots by sequence_order, filtering out hidden shots
  const sortedShots = [...shots]
    .filter((s: any) => !s.hidden)
    .sort((a, b) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0));
  const selectedScene = scenes.find((s) => s.id === selectedSceneId);
  const sceneRecipeCount = (selectedScene?.reference_assets || []).length;
  const isFirstShotInScene = !!selectedSceneId && !selectedScene?.establishing_frame_path;
  // The scene master: batch coverage operations (ladder/orbits/action) conceptually
  // belong to IT — the master is the visual truth all coverage derives from.
  const masterShot = sortedShots.find((s) => s.frame_image_path && s.frame_image_path === selectedScene?.establishing_frame_path);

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

  // The axis of action reference: camera angles are master-relative by design
  // (the backend compiles orbits relative to the master frame), so the master
  // axis is 0° in this space BY CONSTRUCTION. Using the first positioned shot's
  // angle as the axis — the old behavior — picked an arbitrary line.
  const actionAxisAngle = sceneShotsWithAngles.length > 0 ? 0 : undefined;

  const sceneRecipeAssetIds = new Set((selectedScene?.reference_assets || []).map((a: any) => a.asset_id));

  const handleDuplicate = async (shot: ShotResponse) => {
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
  };

  const handleDelete = async (shotId: string) => {
    if (!confirm("Delete this shot?")) return;
    await deleteShot(projectId, shotId);
    if (selectedShotId === shotId) setSelectedShotId(null);
    await refresh();
  };

  const handleRegenerate = async (shot: ShotResponse) => {
    if (submissionRef.current || regenPoll.isRunning) return;
    // Master regeneration invalidates the visual truth coverage derives from.
    const scene = scenes.find((sc) => sc.id === shot.scene_id);
    const isMaster = Boolean(shot.frame_image_path) && scene?.establishing_frame_path === shot.frame_image_path;
    if (isMaster) {
      const coverageCount = shots.filter((o) => o.scene_id === shot.scene_id && o.id !== shot.id && o.frame_image_path).length;
      if (!confirm(`This shot is the scene MASTER${coverageCount > 0 ? ` — ${coverageCount} coverage shot${coverageCount !== 1 ? "s" : ""} derive${coverageCount === 1 ? "s" : ""} from this frame` : ""}. Regenerating changes the frame that punch-ins crop and orbits reference. Continue?`)) return;
    }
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
        shot.id, prompt, "auto",
        recipeNegative || undefined,
        recipeWidth, recipeHeight,
        recipeSeed,
        (recipeRefPaths && recipeRefPaths.length > 0) ? recipeRefPaths : undefined,
        recipeDenoise, undefined, undefined,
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
        job_id: resp.job_id, model_id: resp.resolved_model_id || "qwen_image_edit", shot_id: shot.id, on_complete: "refresh_composer",
      });

      regenPoll.startPolling(
        () => checkShotFrameStatus(resp.job_id, resp.resolved_model_id || "qwen_image_edit"),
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
    reorderTimerRef.current = setTimeout(async () => { await reorderShots(projectId, newOrder); await refresh(); }, 500);
  };

  useEffect(() => { return () => { if (reorderTimerRef.current) clearTimeout(reorderTimerRef.current); }; }, []);

  // Filmstrip ordering: the master anchors position zero regardless of sequence —
  // it is the scene's visual truth, not merely the first shot. Coverage follows
  // in sequence order.
  const coverageShots = sortedShots.filter((s) => s.id !== masterShot?.id);
  const renderingShotIds = new Set(activeFrameJobs.map((j) => j.shot_id));

  const renderCard = (shot: ShotResponse, idx: number, isMaster: boolean) => {
    const isRendering = renderingShotIds.has(shot.id) || regeneratingId === shot.id;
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
          if (newId) {
            useStudioStore.getState().setActiveInspector("shot");
            if (shot.scene_id && shot.scene_id !== selectedSceneId) {
              useStudioStore.getState().setSelectedSceneId(shot.scene_id);
            }
          }
        }}
        className={`group relative rounded-lg border cursor-pointer transition-all overflow-hidden shrink-0 ${
          isMaster ? "w-72" : "w-52"
        } ${
          selectedShotId === shot.id
            ? "border-studio-accent ring-2 ring-studio-accent/20"
            : dragOverId === shot.id
              ? "border-studio-accent border-dashed"
              : isMaster
                ? "border-amber-500/70 hover:border-amber-400 ring-1 ring-amber-500/30"
                : "border-studio-border hover:border-studio-accent/40"
        } ${draggedId === shot.id ? "opacity-40" : ""} ${isDragging ? "cursor-grabbing" : ""}`}
      >
        <div className="absolute top-1.5 left-1.5 z-10 p-1 rounded bg-black/40 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing">
          <GripVertical className="w-3 h-3 text-white" />
        </div>
        <div className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded text-[10px] font-bold bg-black/60 backdrop-blur-sm text-white">
          #{idx + 1}
        </div>
        {isMaster && (
          <div className="absolute top-7 right-1.5 z-10 px-1.5 py-0.5 rounded text-[8px] font-bold bg-amber-500/90 backdrop-blur-sm text-black tracking-wider">
            MASTER
          </div>
        )}

        <div
          className="bg-black flex items-center justify-center overflow-hidden relative"
          style={{ aspectRatio: shot.generation_recipe?.params?.width && shot.generation_recipe?.params?.height
            ? `${shot.generation_recipe.params.width} / ${shot.generation_recipe.params.height}`
            : "16 / 9" }}
        >
          {shot.frame_image_path ? (
            <img src={shot.frame_image_path} alt={shot.name} className="w-full h-full object-contain" />
          ) : isRendering ? (
            <div className="absolute inset-0 bg-studio-panel animate-pulse flex flex-col items-center justify-center gap-1.5">
              <Loader2 className="w-5 h-5 text-studio-accent animate-spin" />
              <span className="text-[9px] text-studio-muted">rendering…</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 text-studio-muted">
              <Clapperboard className="w-6 h-6 opacity-40" />
              <span className="text-[10px]">No frame</span>
            </div>
          )}
          {isRendering && shot.frame_image_path && (
            <div className="absolute inset-0 bg-black/50 backdrop-blur-[1px] flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-studio-accent animate-spin" />
            </div>
          )}
          {shot.frame_image_path && !isRendering && (
            <button
              onClick={(e) => { e.stopPropagation(); handleRegenerate(shot); }}
              className="absolute bottom-1.5 left-1.5 z-10 p-1.5 rounded-lg bg-black/60 backdrop-blur-sm opacity-0 group-hover:opacity-100 hover:bg-studio-accent text-white transition-all"
              title="Regenerate frame"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          )}
          {(shot as any).identity_check?.verdict === "different" && (
            <div
              className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded text-[8px] font-bold bg-red-600/90 text-white cursor-help"
              title={`Identity drift — the person doesn't match the character sheet. ${(shot as any).identity_check?.detail || ""} Regenerate to re-roll.`}
            >
              ⚠ IDENTITY
            </div>
          )}
          {(shot as any).identity_check?.verdict === "same" && (
            <div
              className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded text-[8px] font-bold bg-emerald-700/80 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-help"
              title="Identity verified against the character sheet"
            >
              ✓ ID
            </div>
          )}
        </div>

        <div className="p-1.5 bg-studio-panel/80">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10px] font-medium truncate flex-1">{shot.name}</p>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-[8px] text-studio-muted">{shot.shot_type}</span>
            {(shot.assets || []).length > 0 && (
              <span className="flex items-center gap-0.5 text-[10px] text-studio-muted">
                <Layers className="w-2.5 h-2.5" />
                {(shot.assets || []).length}
              </span>
            )}
          </div>
        </div>

        <div className="absolute bottom-1.5 right-1.5 z-10 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity" style={{ bottom: "2.6rem" }}>
          {shot.frame_image_path && selectedSceneId && (
            <button
              onClick={(e) => { e.stopPropagation(); setAnchorShotId(shot.id); setShowCreate(true); }}
              className="p-1 rounded-lg bg-black/40 backdrop-blur-sm hover:bg-emerald-600 text-white transition-all"
              title="Derive new shot from this frame"
            >
              <GitBranch className="w-3 h-3" />
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); handleDuplicate(shot); }}
            className="p-1 rounded-lg bg-black/40 backdrop-blur-sm hover:bg-studio-accent text-white transition-all"
            title="Duplicate shot"
          >
            <Copy className="w-3 h-3" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); handleDelete(shot.id); }}
            className="p-1 rounded-lg bg-black/40 backdrop-blur-sm hover:bg-studio-danger/80 text-white transition-all"
            title="Delete shot"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full">
      <ScenePanel projectId={projectId} />

      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-2 shrink-0">
          <div>
            <h2 className="text-sm font-semibold">
              Filmstrip{selectedSceneId ? "" : " — All Scenes"}
            </h2>
            <p className="text-xs text-studio-muted mt-0.5">
              {sortedShots.length} shot{sortedShots.length !== 1 ? "s" : ""} · drag to reorder
            </p>
          </div>
        </div>

        {regenPoll.error && (
          <p role="alert" className="mx-5 mb-2 rounded-lg bg-studio-danger/10 p-3 text-xs text-studio-danger">{regenPoll.error}</p>
        )}
        {showCreate && !selectedSceneId && (
          <div className="mx-5 mb-2 p-3 bg-yellow-500/10 border border-yellow-500/30 rounded-xl text-xs text-yellow-400">
            Select a scene from the left panel first. Shots need a scene to inherit characters, location, and the establishing frame.
          </div>
        )}

        {/* THE FILMSTRIP — horizontal cinematic strip, master anchored at zero */}
        <div className="px-5 shrink-0">
          <div className="rounded-xl bg-neutral-950 border border-studio-border overflow-hidden">
            <div className="h-3.5 bg-neutral-950" style={{ backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.14) 1.8px, transparent 2.2px)", backgroundSize: "16px 100%", backgroundPosition: "4px center", backgroundRepeat: "repeat-x" }} />
            <div className="flex gap-3 items-center overflow-x-auto px-4 py-3 min-h-[10rem]">
              {masterShot && renderCard(masterShot, 0, true)}
              {coverageShots.map((shot, i) => renderCard(shot, masterShot ? i + 1 : i, false))}

              {selectedSceneId && (
                <button
                  onClick={() => setShowCreate(!showCreate)}
                  className={`shrink-0 w-32 self-stretch min-h-[7rem] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1.5 transition-all ${
                    showCreate
                      ? "border-studio-accent bg-studio-accent/10 text-studio-accent"
                      : "border-studio-border text-studio-muted hover:border-studio-accent/50 hover:text-studio-accent"
                  }`}
                >
                  <Plus className="w-5 h-5" />
                  <span className="text-[10px] font-medium">{sortedShots.length === 0 ? "Create master" : "New shot"}</span>
                </button>
              )}
              {!selectedSceneId && sortedShots.length === 0 && (
                <div className="flex flex-col items-center justify-center py-10 px-8 text-center w-full">
                  <Clapperboard className="w-8 h-8 text-studio-muted/50 mb-2" />
                  <p className="text-sm text-studio-muted">Select a scene to start the filmstrip</p>
                </div>
              )}
            </div>
            <div className="h-3.5 bg-neutral-950" style={{ backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.14) 1.8px, transparent 2.2px)", backgroundSize: "16px 100%", backgroundPosition: "4px center", backgroundRepeat: "repeat-x" }} />
          </div>
        </div>

        {/* working surfaces below the strip: batch coverage on the master, then creation */}
        <div className="flex-1 overflow-auto px-5 pt-3 pb-5">
          {showCreate && selectedSceneId && (
            <ShotCreatePanel
              projectId={projectId}
              anchorShot={sortedShots.find((s) => s.id === anchorShotId) || null}
              selectedSceneId={selectedSceneId}
              isFirstShotInScene={isFirstShotInScene}
              sceneRecipeCount={sceneRecipeCount}
              referenceFrameUrl={referenceFrameUrl || undefined}
              ringViews={selectedScene?.angle_ring?.views
                ? Object.entries(selectedScene.angle_ring.views).map(([deg, url]) => ({ angle: Number(deg), url })).filter((v) => v.url)
                : undefined}
              widgetPreviousShots={widgetPreviousShots}
              actionAxisAngle={actionAxisAngle}
              lastShotAngle={lastShotAngle}
              sortedShots={sortedShots}
              assets={assets}
              sceneRecipeAssetIds={sceneRecipeAssetIds}
              onClose={() => { setShowCreate(false); setAnchorShotId(null); }}
              onRefresh={refresh}
            />
          )}
        </div>
      </div>
    </div>
  );
}
