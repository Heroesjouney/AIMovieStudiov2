"use client";

import { useEffect, useState, useRef } from "react";
import { useParams } from "next/navigation";
import { useStudioStore } from "@/lib/store";
import { getDrivers, fetchAssets, fetchShots, fetchScenes, getProject } from "@/lib/api";
import { AssetLibrary } from "@/components/library/MediaLibrary";
import { ShotComposer } from "@/components/shots/ShotComposer";
import { InspectorPanel } from "@/components/studio/InspectorPanel";
import { TimelineEditor } from "@/components/timeline/TimelineEditor";
import { PrevisStage } from "@/components/previs/PrevisStage";
import { UserMenu } from "@/components/UserMenu";
import { Film, Image, Loader2, PanelLeftClose, PanelLeftOpen, Sparkles, Video, ChevronDown, ChevronUp, Settings, Upload, Move3d, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { errorText } from "@/lib/feedback";
import { useAuth } from "@/lib/useAuth";
import { useRouter } from "next/navigation";
import { SettingsPanel } from "@/components/shared/SettingsPanel";
import { ScreenplayImportModal } from "@/components/studio/ScreenplayImportModal";

export default function ProjectWorkspacePage() {
  const params = useParams();
  const projectId = (params.id as string) || "default";
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const {
    setDrivers, setAssets, setShots, setScenes,
    setTimelineProjectId,
    timelineDockOpen, setTimelineDockOpen,
    activeInspector, setSidebarMode, sidebarMode,
    shots, selectedShotId, setSelectedShotId, setActiveInspector,
  } = useStudioStore();

  const [loaded, setLoaded] = useState(false);
  // loadError: the workspace never opened. online: the server still answers now.
  // They are separate so a dropped connection doesn't tear down unsaved work.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [online, setOnline] = useState(true);
  const [projectName, setProjectName] = useState("");
  const connected = !loadError;
  const [showSettings, setShowSettings] = useState(false);
  const [showScreenplayImport, setShowScreenplayImport] = useState(false);
  const [assetPanelCollapsed, setAssetPanelCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [storyboardCollapsed, setStoryboardCollapsed] = useState(false);
  const [timelineDockHeight, setTimelineDockHeight] = useState(45); // percentage
  const [dockTab, setDockTab] = useState<"timeline" | "previs">("timeline");
  const dragRef = useRef<HTMLDivElement | null>(null);

  // Derive sidebar mode from inspector + dock state
  useEffect(() => {
    if (activeInspector === "camera") setSidebarMode("camera");
    else if (timelineDockOpen) setSidebarMode("timeline");
    else setSidebarMode("default");
  }, [activeInspector, timelineDockOpen, setSidebarMode]);

  // Reset maximize when timeline dock closes
  // Reset storyboard collapse when timeline dock closes
  useEffect(() => {
    if (!timelineDockOpen && storyboardCollapsed) setStoryboardCollapsed(false);
  }, [timelineDockOpen, storyboardCollapsed]);

  // Open the bottom dock to a specific tab (timeline or previs).
  // Collapse the storyboard to a thumbnail strip so the dock gets full height
  // (matches the original timeline dock open behavior).
  const openDock = (tab: "timeline" | "previs") => {
    setDockTab(tab);
    setTimelineDockOpen(true);
    setStoryboardCollapsed(true);
  };

  // Toggle timeline dock — closes if already on the timeline tab, else opens to it
  const handleTimelineToggle = () => {
    if (timelineDockOpen && dockTab === "timeline") {
      setTimelineDockOpen(false);
      setStoryboardCollapsed(false);
    } else {
      openDock("timeline");
    }
  };

  // Toggle previs dock — closes if already on the previs tab, else opens to it
  const handlePrevisToggle = () => {
    if (timelineDockOpen && dockTab === "previs") {
      setTimelineDockOpen(false);
      setStoryboardCollapsed(false);
    } else {
      openDock("previs");
    }
  };

  // Drag-to-resize for timeline dock
  useEffect(() => {
    if (!timelineDockOpen || storyboardCollapsed) return;
    const el = dragRef.current;
    if (!el) return;

    let startY = 0;
    let startPct = 45;
    // Track the current height in a ref-like local so the effect does not
    // need to re-run on every drag movement — re-running mid-drag would tear
    // down the in-flight window listeners and freeze the drag.
    let currentPct = timelineDockHeight;

    const onMouseMove = (e: MouseEvent) => {
      const container = el.parentElement;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const deltaPx = e.clientY - startY;
      const deltaPct = (deltaPx / rect.height) * 100;
      const newPct = Math.max(20, Math.min(80, startPct - deltaPct));
      currentPct = newPct;
      setTimelineDockHeight(newPct);
    };

    const onMouseUp = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    const onMouseDown = (e: MouseEvent) => {
      e.preventDefault();
      startY = e.clientY;
      startPct = currentPct;
      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    };

    el.addEventListener("mousedown", onMouseDown);
    return () => {
      el.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timelineDockOpen, storyboardCollapsed]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/");
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    // Keep timeline.projectId in sync with the URL so components that read
    // from the store (e.g. PrevisInspector) use the correct project.
    setTimelineProjectId(projectId);
    let cancelled = false;
    setLoaded(false);
    setLoadError(null);
    const init = async () => {
      try {
        const [project, drivers, assets, shots, scenes] = await Promise.all([
          getProject(projectId),
          getDrivers(),
          fetchAssets(projectId),
          fetchShots(projectId),
          fetchScenes(projectId),
        ]);
        if (cancelled) return;
        setProjectName(project.name);
        setDrivers(drivers.image, drivers.video, drivers.audio);
        setAssets(assets);
        setShots(shots);
        setScenes(scenes);
        setOnline(true);
      } catch (e) {
        if (cancelled) return;
        console.error("Failed to load project data:", e);
        setLoadError(errorText(e));
        setOnline(false);
      }
      setLoaded(true);
    };
    init();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, loadAttempt]);

  // Keep the status in the header true after the page has loaded.
  useEffect(() => {
    if (!loaded || loadError) return;
    let cancelled = false;
    const check = async () => {
      if (document.hidden) return;
      try { await getProject(projectId); if (!cancelled) setOnline(true); }
      catch { if (!cancelled) setOnline(false); }
    };
    const timer = window.setInterval(check, online ? 15000 : 4000);
    window.addEventListener("focus", check);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("focus", check); };
  }, [loaded, loadError, online, projectId]);

  useEffect(() => {
    if (projectName) document.title = `${projectName} · AI Movie Studio 2`;
  }, [projectName]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-14 bg-studio-panel/80 backdrop-blur-md border-b border-studio-border flex items-center px-4 shrink-0">
        {/* Logo + project name */}
        <Link href="/projects" title="All projects" className="flex min-w-0 items-center gap-2.5 group">
          <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-studio-accent/10 border border-studio-accent/20 group-hover:bg-studio-accent/20 transition-colors">
            <Film className="w-4 h-4 text-studio-accent" />
          </div>
          <h1 className="truncate text-sm font-semibold">{projectName || (loaded ? projectId : "Loading…")}</h1>
        </Link>

        {/* Right side */}
        <div className="ml-auto flex items-center gap-3">
          {/* Connection status */}
          <div role="status" className="flex items-center gap-1.5 text-xs">
            <div aria-hidden className={`w-2 h-2 rounded-full ${!loaded ? "bg-studio-warning" : online ? "bg-studio-success" : "bg-studio-danger"}`} />
            <span className={online ? "text-studio-muted" : "font-medium text-red-400"}>{!loaded ? "Connecting…" : online ? "Connected" : "Offline"}</span>
          </div>

          <div className="w-px h-5 bg-studio-border" />

          {/* Timeline dock toggle */}
          <button
            onClick={handleTimelineToggle}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
              timelineDockOpen && dockTab === "timeline"
                ? "bg-studio-accent text-white"
                : "text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Timeline</span>
            {timelineDockOpen && dockTab === "timeline" ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>

          {/* Previs dock toggle */}
          <button
            onClick={handlePrevisToggle}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
              timelineDockOpen && dockTab === "previs"
                ? "bg-studio-accent text-white"
                : "text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
            }`}
          >
            <Move3d className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Previs</span>
            {timelineDockOpen && dockTab === "previs" ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>

          <div className="w-px h-5 bg-studio-border" />

          {/* Screenplay import */}
          <button
            onClick={() => setShowScreenplayImport(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-studio-muted hover:text-studio-text hover:bg-studio-panelHover transition-colors"
            title="Import Fountain screenplay"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Screenplay</span>
          </button>

          <div className="w-px h-5 bg-studio-border" />

          {/* Settings */}
          <button
            onClick={() => setShowSettings(true)}
            className="p-1.5 rounded-lg text-studio-muted hover:text-studio-text hover:bg-studio-panelHover transition-colors"
            title="Settings & API Keys"
          >
            <Settings className="w-4 h-4" />
          </button>

          <UserMenu />
        </div>
      </header>

      {/* Main content — 3-pane layout */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Far-left pane: Asset Library (collapsible, near scenes) */}
        {!loaded || !connected ? null : (
          <aside className={`bg-studio-panel/50 border-r border-studio-border overflow-hidden shrink-0 transition-all duration-200 ${assetPanelCollapsed ? "w-10" : "w-64"}`}>
            {assetPanelCollapsed ? (
              <div className="flex flex-col items-center pt-3 gap-3">
                <button
                  onClick={() => setAssetPanelCollapsed(false)}
                  className="p-1.5 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
                  title="Expand asset library"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <Image className="w-4 h-4 text-studio-muted/50" />
              </div>
            ) : (
              <div className="h-full flex flex-col">
                <div className="flex items-center justify-between px-3 pt-2 pb-1">
                  <h2 className="text-xs font-semibold text-studio-muted uppercase tracking-wider">Library</h2>
                  <button
                    onClick={() => setAssetPanelCollapsed(true)}
                    className="p-1 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
                    title="Collapse asset library"
                  >
                    <PanelLeftClose className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto">
                  <AssetLibrary projectId={projectId} mode={sidebarMode} />
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Left pane: Inspector (collapsible) */}
        {!loaded || !connected ? null : (
          <aside className={`shrink-0 overflow-hidden transition-all duration-200 ${inspectorCollapsed ? "w-10" : "w-[420px]"}`}>
            {inspectorCollapsed ? (
              <div className="flex flex-col items-center pt-3 gap-3 bg-studio-panel/30 border-r border-studio-border h-full">
                <button
                  onClick={() => setInspectorCollapsed(false)}
                  className="p-1.5 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
                  title="Expand inspector"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <Sparkles className="w-4 h-4 text-studio-muted/50" />
              </div>
            ) : (
              <div className="h-full flex flex-col">
                <div className="flex items-center justify-between px-3 pt-2 pb-1 bg-studio-panel/50 border-b border-studio-border shrink-0">
                  <h2 className="text-xs font-semibold text-studio-muted uppercase tracking-wider">Inspector</h2>
                  <button
                    onClick={() => setInspectorCollapsed(true)}
                    className="p-1 rounded-lg hover:bg-studio-panelHover text-studio-muted hover:text-studio-accent transition-colors"
                    title="Collapse inspector"
                  >
                    <PanelLeftClose className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 overflow-hidden min-h-0">
                  <InspectorPanel projectId={projectId} />
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Center pane: Storyboard + Timeline dock */}
        <main className="flex-1 flex flex-col overflow-hidden min-h-0 bg-studio-bg">
          {!loaded ? (
            <div className="flex flex-col items-center justify-center h-full gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-studio-accent" />
              <p className="text-sm text-studio-muted">Loading workspace…</p>
            </div>
          ) : !connected ? (
            <div className="flex flex-col items-center justify-center h-full gap-3">
              <div className="w-12 h-12 rounded-full bg-studio-danger/10 flex items-center justify-center">
                <AlertTriangle aria-hidden className="w-5 h-5 text-red-400" />
              </div>
              <p className="text-sm font-medium">Couldn’t open the project</p>
              <p role="alert" className="max-w-md px-4 text-center text-xs text-studio-muted break-words">{loadError}</p>
              <div className="mt-2 flex gap-2">
                <button onClick={() => setLoadAttempt((n) => n + 1)} className="rounded-lg bg-studio-accent px-4 py-2 text-xs font-medium text-white hover:bg-studio-accentDim">Try Again</button>
                <Link href="/projects" className="rounded-lg border border-studio-border px-4 py-2 text-xs font-medium hover:bg-studio-panelHover">All Projects</Link>
              </div>
            </div>
          ) : (
            <>
              {/* Storyboard area (collapses to thumbnail strip) */}
              {!storyboardCollapsed && (
                <div className="flex-1 overflow-hidden min-h-0 flex flex-col" style={timelineDockOpen ? { height: `${100 - timelineDockHeight}%` } : undefined}>
                  <div className="flex-1 overflow-hidden min-h-0">
                    <ShotComposer projectId={projectId} />
                  </div>
                </div>
              )}

              {/* Storyboard collapsed — thumbnail strip */}
              {storyboardCollapsed && (
                <div className="flex items-center gap-2 px-3 py-1.5 bg-studio-panel/50 border-b border-studio-border shrink-0 overflow-x-auto">
                  <span className="text-[11px] text-studio-muted uppercase tracking-wider shrink-0">Shots</span>
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {[...shots].sort((a, b) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0)).map((shot, idx) => (
                      <button
                        key={shot.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedShotId(shot.id);
                          setActiveInspector("shot");
                        }}
                        className={`relative shrink-0 rounded border transition-all overflow-hidden ${
                          selectedShotId === shot.id
                            ? "border-studio-accent ring-1 ring-studio-accent/40"
                            : "border-studio-border hover:border-studio-accent/40"
                        }`}
                        title={`${idx + 1}. ${shot.name}`}
                      >
                        <div className="w-16 h-9 bg-studio-bg flex items-center justify-center">
                          {shot.frame_image_path ? (
                            <img src={shot.frame_image_path} alt={shot.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[10px] text-studio-muted">No frame</span>
                          )}
                        </div>
                        <div className="absolute top-0 left-0 px-0.5 text-[10px] font-bold bg-black/60 text-white rounded-br">
                          {idx + 1}
                        </div>
                      </button>
                    ))}
                    {shots.length === 0 && (
                      <span className="text-[11px] text-studio-muted">No shots yet</span>
                    )}
                  </div>
                  <button
                    onClick={() => setStoryboardCollapsed(false)}
                    className="flex items-center gap-1 px-2 py-0.5 text-[11px] text-studio-muted hover:text-studio-accent rounded transition-colors shrink-0 ml-auto"
                    title="Restore storyboard"
                  >
                    <ChevronDown className="w-3 h-3" />
                    Restore
                  </button>
                </div>
              )}

              {/* Bottom dock — tabs: Timeline / Previs (collapsible, resizable) */}
              {timelineDockOpen && (
                <div
                  className={`border-t border-studio-border animate-fade-in overflow-hidden flex flex-col ${storyboardCollapsed ? "flex-1" : ""}`}
                  style={storyboardCollapsed ? undefined : { height: `${timelineDockHeight}%` }}
                >
                  {/* Drag handle for resizing */}
                  {!storyboardCollapsed && (
                    <div
                      ref={dragRef}
                      className="h-1.5 bg-studio-border hover:bg-studio-accent/40 cursor-row-resize shrink-0 transition-colors"
                    />
                  )}

                  {/* Dock tab bar */}
                  <div className="flex items-center gap-0.5 px-2 pt-1 pb-1 bg-studio-panel/50 border-b border-studio-border shrink-0">
                    <button
                      onClick={() => setDockTab("timeline")}
                      className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all ${
                        dockTab === "timeline"
                          ? "bg-studio-accent text-white"
                          : "text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
                      }`}
                    >
                      <Video className="w-3 h-3" />
                      Timeline
                    </button>
                    <button
                      onClick={() => setDockTab("previs")}
                      className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all ${
                        dockTab === "previs"
                          ? "bg-studio-accent text-white"
                          : "text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
                      }`}
                    >
                      <Move3d className="w-3 h-3" />
                      Previs
                    </button>
                  </div>

                  {/* Dock content — single instance, swapped by tab */}
                  <div className="flex-1 overflow-hidden min-h-0">
                    {dockTab === "timeline" ? (
                      <TimelineEditor projectId={projectId} />
                    ) : (
                      <div className="h-full p-2">
                        <PrevisStage />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Settings Modal */}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}

      {/* Screenplay Import Modal */}
      {showScreenplayImport && (
        <ScreenplayImportModal projectId={projectId} onClose={() => setShowScreenplayImport(false)} />
      )}
    </div>
  );
}
