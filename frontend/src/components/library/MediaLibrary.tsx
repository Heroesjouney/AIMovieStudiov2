"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useStudioStore } from "@/lib/store";
import {
  fetchAssets, uploadAsset, deleteAsset, getAssetThumbnailUrl,
  listVideoAssets, uploadVideoAsset, deleteVideoAsset, getVideoAssetUrl,
  listAudioFiles, uploadAudioFile, deleteAudioFile, getAudioUrl,
  listImageAssets, deleteImageAsset, uploadImageAsset,
  fetchShots, selectVideoTake, deleteVideoTake, cleanupStaleVideoRefs, VideoAsset, AudioFileItem, ShotResponse, VideoTake, ImageAssetItem,
} from "@/lib/api";
import {
  User, MapPin, Package, Car, Upload, Trash2, ImageIcon, Loader2,
  Film, Music, Video, Plus, X, ChevronDown, ChevronRight,
  Search, Send, Check, Clapperboard, Camera, Palette, Wand2, Play,
} from "lucide-react";
import { AssetDetailPanel } from "./AssetDetailPanel";
import { confirmDialog, errorText, toast } from "@/lib/feedback";
import { acceptFor, checkMediaFile, isReadableImage } from "@/lib/uploads";
import { useDialog } from "@/lib/useDialog";
import { editTimeline } from "@/lib/timelineSync";

const typeIcons: Record<string, any> = {
  character: User,
  location: MapPin,
  prop: Package,
  vehicle: Car,
  style: Palette,
  effect: Wand2,
};

const typeFilters = [
  { id: "all", label: "All" },
  { id: "character", label: "Characters" },
  { id: "location", label: "Locations" },
  { id: "prop", label: "Props" },
  { id: "vehicle", label: "Vehicles" },
  { id: "style", label: "Styles" },
  { id: "effect", label: "Effects" },
];

interface AssetLibraryProps {
  projectId: string;
  mode?: "default" | "timeline" | "camera";
}

/** What a section shows while it loads, when loading failed, and when it is empty. */
function SectionStatus({ loading, error, empty, onRetry }: {
  loading: boolean;
  error?: string | null;
  empty: string | null;
  onRetry: () => void;
}) {
  if (error) {
    return (
      <div role="alert" className="mx-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-[11px] text-red-300">
        <p className="break-words">{error}</p>
        <button onClick={onRetry} className="mt-1 font-medium underline hover:text-white">Try Again</button>
      </div>
    );
  }
  if (loading) {
    return (
      <p role="status" className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-studio-muted">
        <Loader2 aria-hidden className="h-3 w-3 animate-spin" /> Loading…
      </p>
    );
  }
  return empty ? <p className="px-2 py-1 text-[11px] text-studio-muted">{empty}</p> : null;
}

function AudioRow({
  item,
  onAdd,
  onDelete,
}: {
  item: AudioFileItem;
  onAdd: () => void;
  onDelete: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const displayName = item.filename.replace(/\.[^./\\]+$/, "");

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      audio.play().catch((err) => {
        setPlaying(false);
        toast.error(`Can’t play “${item.filename}”`, err);
      });
    }
    setPlaying(!playing);
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
  };

  const formatDuration = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div
      onClick={onAdd}
      className="group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-studio-border/40 cursor-pointer transition-all"
    >
      <audio
        ref={audioRef}
        src={item.audio_url}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={handleLoadedMetadata}
        preload="metadata"
      />
      <button
        onClick={togglePlay}
        aria-label={`${playing ? "Pause" : "Play"} ${displayName}`}
        className="w-8 h-8 rounded bg-studio-bg flex items-center justify-center shrink-0 hover:bg-studio-accent/20 transition-colors"
      >
        {playing ? (
          <span className="text-studio-accent text-xs">⏸</span>
        ) : (
          <Play className="w-3.5 h-3.5 text-studio-muted group-hover:text-studio-accent" />
        )}
      </button>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-studio-text truncate">{displayName}</p>
        <p className="text-[11px] text-studio-muted">{item.filename}{duration !== null && ` · ${formatDuration(duration)}`}</p>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        aria-label={`Delete ${item.filename}`}
        className="p-1.5 rounded hover:bg-red-500/20 text-studio-muted hover:text-red-400 opacity-100 transition-all shrink-0"
      >
        <Trash2 className="w-3 h-3" />
      </button>
      <AddButton label={`Add ${displayName} to timeline`} onClick={onAdd} />
    </div>
  );
}

/** Keyboard-reachable counterpart of clicking the whole row. */
function AddButton({ label, onClick, icon: Icon = Plus }: { label: string; onClick: () => void; icon?: typeof Plus }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      aria-label={label}
      title={label}
      className="p-1.5 rounded text-studio-muted hover:bg-studio-accent/20 group-hover:text-studio-accent shrink-0"
    >
      <Icon aria-hidden className="w-3.5 h-3.5" />
    </button>
  );
}

export function AssetLibrary({ projectId, mode = "default" }: AssetLibraryProps) {
  const {
    assets, setAssets, selectedAssetId, setSelectedAssetId,
    addTimelineClip, addAudioTrack, removeTimelineClipsBySourceId,
    audioLibraryRefreshToken, videoLibraryRefreshToken,
    scenes, selectedShotId, setSelectedShotId,
    shots: storeShots, setShots: setStoreShots,
  } = useStudioStore();
  const [filter, setFilter] = useState("all");
  const [universalUploading, setUniversalUploading] = useState(false);
  const [fileDragOver, setFileDragOver] = useState(false);
  const universalFileRef = useRef<HTMLInputElement>(null);

  // Pending image upload (shows Create Asset dialog)
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingImageName, setPendingImageName] = useState("");
  const [pendingImageType, setPendingImageType] = useState("character");
  const [pendingImageError, setPendingImageError] = useState<string | null>(null);

  // Why a section failed to load, keyed by section
  const [loadErrors, setLoadErrors] = useState<Record<string, string | null>>({});
  const setLoadError = useCallback(
    (section: string, err: unknown | null) =>
      setLoadErrors((prev) => ({ ...prev, [section]: err === null ? null : errorText(err) })),
    []
  );

  // Object URL for the pending image preview — created once per file and
  // revoked on change/unmount. Creating it inline in JSX would leak a new
  // URL (pinning the blob in memory) on every re-render.
  const pendingImagePreviewUrl = useMemo(
    () => (pendingImage ? URL.createObjectURL(pendingImage) : null),
    [pendingImage]
  );
  useEffect(() => () => { if (pendingImagePreviewUrl) URL.revokeObjectURL(pendingImagePreviewUrl); }, [pendingImagePreviewUrl]);

  // Timeline mode state
  const [videoAssets, setVideoAssets] = useState<VideoAsset[]>([]);
  const [videoAssetsLoading, setVideoAssetsLoading] = useState(false);

  const [imageAssets, setImageAssets] = useState<ImageAssetItem[]>([]);
  const [imageAssetsLoading, setImageAssetsLoading] = useState(false);

  const [audioFiles, setAudioFiles] = useState<AudioFileItem[]>([]);
  const [audioLoading, setAudioLoading] = useState(false);


  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    assets: true,
    videos: true,
    uploadedVideos: true,
    audio: true,
    frames: true,
    images: true,
  });

  // Collapsed scene groups (keyed by "section:sceneId", e.g. "frames:scene_1")
  const [collapsedScenes, setCollapsedScenes] = useState<Record<string, boolean>>({});
  const toggleScene = (section: string, sceneId: string) =>
    setCollapsedScenes((prev) => ({ ...prev, [`${section}:${sceneId}`]: !prev[`${section}:${sceneId}`] }));
  const isSceneCollapsed = (section: string, sceneId: string) => !!collapsedScenes[`${section}:${sceneId}`];

  // Timeline library: search + expanded takes
  const [timelineSearch, setTimelineSearch] = useState("");
  const [expandedTakes, setExpandedTakes] = useState<Record<string, boolean>>({});
  const [previewTake, setPreviewTake] = useState<{ path: string; id: string; model_id: string; shotName: string } | null>(null);

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const refresh = async () => {
    try {
      setAssets(await fetchAssets(projectId));
      setLoadError("assets", null);
    } catch (err) {
      setLoadError("assets", err);
    }
  };

  const loadVideoAssets = useCallback(async () => {
    setVideoAssetsLoading(true);
    try {
      const res = await listVideoAssets(projectId);
      setVideoAssets(res.videos || []);
      setLoadError("videos", null);
    } catch (err) {
      setLoadError("videos", err);
    }
    setVideoAssetsLoading(false);
  }, [projectId, setLoadError]);

  const loadImageAssets = useCallback(async () => {
    setImageAssetsLoading(true);
    try {
      const res = await listImageAssets(projectId);
      setImageAssets(res.images || []);
      setLoadError("images", null);
    } catch (err) {
      setLoadError("images", err);
    }
    setImageAssetsLoading(false);
  }, [projectId, setLoadError]);

  const loadAudioFiles = useCallback(async () => {
    setAudioLoading(true);
    try {
      const res = await listAudioFiles(projectId);
      setAudioFiles(res.files || []);
      setLoadError("audio", null);
    } catch (err) {
      setLoadError("audio", err);
    }
    setAudioLoading(false);
  }, [projectId, setLoadError]);

  const loadShots = useCallback(async () => {
    try {
      const res = await fetchShots(projectId);
      setStoreShots(res);
    } catch (err) {
      toast.error("Couldn’t load shots", err, { label: "Try Again", onClick: () => void loadShots() });
    }
  }, [projectId, setStoreShots]);

  // Single mount effect: load assets, videos, audio, images, and shots
  useEffect(() => {
    void refresh();
    void loadVideoAssets();
    void loadAudioFiles();
    void loadImageAssets();
    if (storeShots.length === 0) {
      void loadShots();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Auto-cleanup stale video references on mount (run once)
  useEffect(() => {
    void (async () => {
      try {
        const result = await cleanupStaleVideoRefs(projectId);
        if (result.cleaned > 0) {
          const fresh = await fetchShots(projectId);
          useStudioStore.getState().setShots(fresh);
        }
      } catch {
        // Non-critical — ignore
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reload audio when refresh token changes (e.g. after TTS generation)
  useEffect(() => {
    if (audioLibraryRefreshToken > 0) {
      void loadAudioFiles();
    }
  }, [audioLibraryRefreshToken, loadAudioFiles]);

  // Reload videos when refresh token changes (e.g. after previs save)
  useEffect(() => {
    if (videoLibraryRefreshToken > 0) {
      void loadVideoAssets();
    }
  }, [videoLibraryRefreshToken, loadVideoAssets]);

  const typeFiltered = filter === "all" ? assets : assets.filter((a) => a.type === filter);
  const selectedAsset = assets.find((a) => a.id === selectedAssetId);

  const handleUploadFile = async (file: File) => {
    const check = checkMediaFile(file, "image", "video", "audio");
    if (!check.ok) {
      toast.error(`Can’t add “${file.name}”`, check.reason);
      return;
    }
    setUniversalUploading(true);
    try {
      if (check.kind === "image") {
        if (!(await isReadableImage(file))) {
          toast.error(`Can’t add “${file.name}”`, "The file is damaged or isn’t really an image. Open it on your computer, save it as PNG or JPG, and try again.");
          return;
        }
        setPendingImageError(null);
        setPendingImage(file);
        setPendingImageName(file.name.replace(/\.[^.]+$/, ""));
        setPendingImageType(filter === "all" ? "character" : filter);
        return;
      }
      if (check.kind === "video") {
        await uploadVideoAsset(file, projectId);
        await loadVideoAssets();
      } else {
        await uploadAudioFile(file, projectId);
        await loadAudioFiles();
      }
      toast.success(`Uploaded “${file.name}”`);
    } catch (err) {
      toast.error(`Couldn’t upload “${file.name}”`, err, { label: "Try Again", onClick: () => void handleUploadFile(file) });
    } finally {
      setUniversalUploading(false);
    }
  };

  const handleUniversalUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // lets the same file be picked again
    if (file) void handleUploadFile(file);
  };

  const closePendingImage = () => {
    setPendingImage(null);
    setPendingImageName("");
    setPendingImageError(null);
  };

  // The dialog stays open on failure, so the name and type aren't lost.
  const savePendingImage = async (save: () => Promise<unknown>, done: string) => {
    setUniversalUploading(true);
    setPendingImageError(null);
    try {
      await save();
      closePendingImage();
      toast.success(done);
    } catch (err) {
      setPendingImageError(errorText(err));
    } finally {
      setUniversalUploading(false);
    }
  };

  const handleConfirmCreateAsset = () => {
    const name = pendingImageName.trim();
    if (!pendingImage || !name) return;
    void savePendingImage(async () => {
      await uploadAsset(projectId, name, pendingImageType, pendingImage);
      await refresh();
    }, `Created asset “${name}”`);
  };

  const handleCancelCreateAsset = () => {
    if (!universalUploading) closePendingImage();
  };

  const handleQuickImageUpload = () => {
    if (!pendingImage) return;
    void savePendingImage(async () => {
      await uploadImageAsset(pendingImage, projectId);
      await loadImageAssets();
    }, `Uploaded “${pendingImage.name}”`);
  };

  const createDialogRef = useDialog<HTMLDivElement>(handleCancelCreateAsset, !!pendingImage);
  const previewDialogRef = useDialog<HTMLDivElement>(() => setPreviewTake(null), !!previewTake);

  const handleDelete = async (assetId: string) => {
    const name = assets.find((a) => a.id === assetId)?.name ?? "asset";
    if (!(await confirmDialog({ title: `Delete “${name}”?`, body: "The asset and its images are removed from the project. This can’t be undone.", confirmLabel: "Delete Asset", danger: true }))) return;
    try {
      await deleteAsset(projectId, assetId);
      if (selectedAssetId === assetId) setSelectedAssetId(null);
      await refresh();
    } catch (err) {
      toast.error(`Couldn’t delete “${name}”`, err);
    }
  };

  // --- Timeline mode helpers ---

  // Unified media duration helper (works for both video and audio)
  const getMediaDurationSeconds = async (url: string, type: "video" | "audio" = "video"): Promise<number | null> => {
    try {
      const duration = await new Promise<number>((resolve, reject) => {
        const el = type === "video" ? document.createElement("video") : document.createElement("audio");
        el.preload = "metadata";
        if (type === "video") el.muted = true;
        el.src = url;
        let timeoutId: number | null = null;
        const cleanup = () => {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
          el.removeEventListener("loadedmetadata", onLoaded);
          el.removeEventListener("error", onError);
          el.src = "";
        };
        const onLoaded = () => {
          if (Number.isFinite(el.duration) && el.duration > 0) {
            cleanup();
            resolve(el.duration);
          }
        };
        const onError = () => { cleanup(); reject(new Error("media metadata error")); };
        timeoutId = window.setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 8000);
        el.addEventListener("loadedmetadata", onLoaded, { once: true });
        el.addEventListener("error", onError, { once: true });
        el.load();
      });
      return Number.isFinite(duration) && duration > 0 ? duration : null;
    } catch { return null; }
  };

  // Shared helper: add any media (video or audio) to the timeline.
  // Extracts the duplicated start-time/group-id/audio-track logic.
  const addMediaToTimeline = async (
    url: string,
    name: string,
    sourceId: string,
    sourceType: "shot" | "asset_image" | "audio",
    duration: number | null,
    options?: { placeAudioTrack?: boolean; isImage?: boolean }
  ) => {
    const groupId = `grp_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const dur = typeof duration === "number" && duration > 0 ? duration : options?.isImage ? 5 : null;
    try {
      await editTimeline(projectId, () => {
    const { timeline } = useStudioStore.getState();
    const existingClips = timeline.videoTracks?.[0]?.clips ?? [];
    const startTime = existingClips.reduce((max, c) => {
      const d = typeof c.trimOutSeconds === "number" && c.trimOutSeconds > (c.trimInSeconds ?? 0)
        ? c.trimOutSeconds - (c.trimInSeconds ?? 0)
        : typeof c.mediaDurationSeconds === "number" && c.mediaDurationSeconds > 0
          ? c.mediaDurationSeconds
          : 5;
      return Math.max(max, c.startTime + d);
    }, 0);

    addTimelineClip("video", {
      sourceType,
      sourceId,
      name,
      sourceUrl: url,
      trimInSeconds: 0,
      trimOutSeconds: dur,
      startTime,
      mediaDurationSeconds: dur,
      groupId,
    });

    if (options?.placeAudioTrack && !options?.isImage) {
      const audioTracksList = timeline.audioTracks ?? [];
      const emptyTrack = audioTracksList.find((t) => (t.clips ?? []).length === 0);
      let targetAudioTrackId = emptyTrack?.id ?? null;
      if (!targetAudioTrackId) {
        const nextIdx = audioTracksList.reduce((max, t) => {
          const m = /^a(\d+)$/.exec(t.id);
          const n = m ? Number(m[1]) : 0;
          return Number.isFinite(n) ? Math.max(max, n) : max;
        }, 0) + 1;
        targetAudioTrackId = `a${nextIdx}`;
        addAudioTrack();
      }
      addTimelineClip("audio", {
        sourceType,
        sourceId,
        name: `${name} (Audio)`,
        sourceUrl: url,
        trimInSeconds: 0,
        trimOutSeconds: dur,
        startTime,
        mediaDurationSeconds: dur,
        groupId,
      }, targetAudioTrackId);
    }
      });
      toast.success(`Added “${name}” to the timeline`);
    } catch (err) {
      toast.error(`Couldn’t add “${name}” to the timeline`, err);
    }
  };

  /** A deleted file must not leave dead clips behind, even with the timeline closed. */
  const removeClipsOf = (sourceId: string) =>
    editTimeline(projectId, () => removeTimelineClipsBySourceId(sourceId))
      .catch((err) => toast.error(`“${sourceId}” is deleted, but its clips are still on the timeline`, err));

  const handleAddAssetToTimeline = async (asset: any) => {
    const url = getAssetThumbnailUrl(asset);
    if (!url) return;
    addMediaToTimeline(url, asset.name, asset.id, "asset_image", null, { isImage: true });
  };

  const handleAddShotToTimeline = async (shot: any) => {
    const videoUrl = shot.video_clip_path;
    const imageUrl = shot.frame_image_path;
    if (!videoUrl && !imageUrl) return;
    if (videoUrl) {
      const duration = await getMediaDurationSeconds(videoUrl);
      addMediaToTimeline(videoUrl, shot.name, shot.id, "shot", duration, { placeAudioTrack: true });
    } else if (imageUrl) {
      addMediaToTimeline(imageUrl, shot.name, shot.id, "asset_image", null, { isImage: true });
    }
  };

  const handleAddVideoAssetToTimeline = async (video: VideoAsset) => {
    const url = getVideoAssetUrl(video.video_url);
    let duration = await getMediaDurationSeconds(url);
    if ((!duration || duration <= 0) && video.duration_seconds && video.duration_seconds > 0) {
      duration = video.duration_seconds;
    }
    addMediaToTimeline(url, video.filename, video.filename, "shot", duration, { placeAudioTrack: true });
  };

  const handleAddAudioToTimeline = async (item: AudioFileItem) => {
    const url = getAudioUrl(item.audio_url);
    const duration = await getMediaDurationSeconds(url, "audio");
    try {
      await editTimeline(projectId, () => addTimelineClip("audio", {
        sourceType: "audio",
        sourceId: item.filename,
        name: item.filename,
        sourceUrl: url,
        trimInSeconds: 0,
        trimOutSeconds: typeof duration === "number" ? duration : null,
        mediaDurationSeconds: typeof duration === "number" ? duration : null,
      }));
      toast.success(`Added “${item.filename}” to the timeline`);
    } catch (err) {
      toast.error(`Couldn’t add “${item.filename}” to the timeline`, err);
    }
  };

  // Send a specific take to the timeline
  const handleAddTakeToTimeline = async (shot: ShotResponse, take: VideoTake) => {
    const duration = await getMediaDurationSeconds(take.path);
    addMediaToTimeline(take.path, `${shot.name} (Take ${take.id})`, `${shot.id}_${take.id}`, "shot", duration, { placeAudioTrack: true });
  };

  // Select a take as the shot's active video
  const handleSelectTakeInLibrary = async (shotId: string, takeId: string) => {
    try {
      await selectVideoTake(projectId, shotId, takeId);
      const fresh = await fetchShots(projectId);
      setStoreShots(fresh);
    } catch (err) {
      toast.error("Couldn’t switch takes", err);
    }
  };

  // Delete a take from a shot
  const handleDeleteTakeInLibrary = async (shotId: string, takeId: string) => {
    try {
      await deleteVideoTake(projectId, shotId, takeId);
      const fresh = await fetchShots(projectId);
      setStoreShots(fresh);
    } catch (err) {
      toast.error("Couldn’t delete the take", err);
    }
  };

  // Remove references to video files that no longer exist on disk
  const handleCleanupStaleVideos = async () => {
    try {
      const result = await cleanupStaleVideoRefs(projectId);
      const fresh = await fetchShots(projectId);
      setStoreShots(fresh);
      if (result.cleaned > 0) toast.success(`Removed ${result.cleaned} broken video link${result.cleaned === 1 ? "" : "s"}`);
      else toast.info("No broken video links found");
    } catch (err) {
      toast.error("Couldn’t check for broken video links", err);
    }
  };

  const handleDeleteVideoAsset = async (video: VideoAsset) => {
    if (!(await confirmDialog({ title: `Delete “${video.filename}”?`, body: "The file is deleted and its clips are removed from the timeline. This can’t be undone.", confirmLabel: "Delete File", danger: true }))) return;
    try {
      await deleteVideoAsset(projectId, video.filename);
      await removeClipsOf(video.filename);
      await loadVideoAssets();
    } catch (err) {
      toast.error(`Couldn’t delete “${video.filename}”`, err);
    }
  };

  const handleDeleteImageAsset = async (image: ImageAssetItem) => {
    if (!(await confirmDialog({ title: `Delete “${image.filename}”?`, body: "The file is deleted and its clips are removed from the timeline. This can’t be undone.", confirmLabel: "Delete File", danger: true }))) return;
    try {
      await deleteImageAsset(projectId, image.filename);
      await removeClipsOf(image.filename);
      await loadImageAssets();
    } catch (err) {
      toast.error(`Couldn’t delete “${image.filename}”`, err);
    }
  };

  const handleAddImageToTimeline = async (image: ImageAssetItem) => {
    addMediaToTimeline(image.image_url, image.filename.replace(/\.[^./\\]+$/, ""), image.filename, "asset_image", null, { isImage: true });
  };

  const handleDeleteAudioFile = async (item: AudioFileItem) => {
    if (!(await confirmDialog({ title: `Delete “${item.filename}”?`, body: "The file is deleted and its clips are removed from the timeline. This can’t be undone.", confirmLabel: "Delete File", danger: true }))) return;
    try {
      await deleteAudioFile(projectId, item.filename);
      await removeClipsOf(item.filename);
      await loadAudioFiles();
    } catch (err) {
      toast.error(`Couldn’t delete “${item.filename}”`, err);
    }
  };

  // Single-pass audio categorization
  const AUDIO_CATEGORIES = [
    { key: "voice", test: (f: string) => /chatterbox|fish.?speech|_tts|-tts|cosyvoice|bark|tortoise|voice|speech|dialogue|narration/i.test(f) },
    { key: "music", test: (f: string) => /stable.?audio|_music|-music|musicgen|audiogen|song|score/i.test(f) },
    { key: "foley", test: (f: string) => /hunyuan.?foley|_foley|-foley|foley/i.test(f) },
    { key: "sfx", test: (f: string) => /_sfx|-sfx|effect|impact|whoosh|ambient/i.test(f) },
  ] as const;

  const categorizedAudio = useMemo(() => {
    const groups: Record<string, AudioFileItem[]> = { voice: [], music: [], foley: [], sfx: [], other: [] };
    for (const file of audioFiles) {
      const matched = AUDIO_CATEGORIES.find((c) => c.test(file.filename));
      groups[matched ? matched.key : "other"].push(file);
    }
    return groups;
  }, [audioFiles]);

  // Split shots into video clips (have video_clip_path) and storyboard frames (have frame_image_path)
  const shotsWithVideo = storeShots.filter((s) => s.video_clip_path);
  const shotsWithFramesOnly = storeShots.filter((s) => s.frame_image_path);

  // Group by scene
  const groupShotsByScene = (shotList: any[]) => {
    const groups: Record<string, any[]> = {};
    for (const shot of shotList) {
      const sceneId = shot.scene_id || "__unassigned__";
      if (!groups[sceneId]) groups[sceneId] = [];
      groups[sceneId].push(shot);
    }
    return groups;
  };

  const videoByScene = groupShotsByScene(shotsWithVideo);
  const framesByScene = groupShotsByScene(shotsWithFramesOnly);

  const getSceneName = (sceneId: string) => {
    if (sceneId === "__unassigned__") return "Unassigned";
    const scene = scenes.find((s) => s.id === sceneId);
    return scene?.name || sceneId;
  };

  // Apply search filter across all sections
  const searchLower = timelineSearch.toLowerCase();
  const filterShots = (shotList: any[]) =>
    !timelineSearch ? shotList : shotList.filter((s) => s.name.toLowerCase().includes(searchLower));
  const filterAudio = (fileList: AudioFileItem[]) =>
    !timelineSearch ? fileList : fileList.filter((a) => a.filename.toLowerCase().includes(searchLower));
  const filterAssets = (assetList: typeof assets) =>
    !timelineSearch ? assetList : assetList.filter((a) => a.name.toLowerCase().includes(searchLower));
  const filterImages = (imageList: ImageAssetItem[]) =>
    !timelineSearch ? imageList : imageList.filter((a) => a.filename.toLowerCase().includes(searchLower));
  const filterVideos = (videoList: VideoAsset[]) =>
    !timelineSearch ? videoList : videoList.filter((v) => v.filename.toLowerCase().includes(searchLower));

  const filteredVoiceFiles = filterAudio(categorizedAudio.voice);
  const filteredMusicFiles = filterAudio(categorizedAudio.music);
  const filteredFoleyFiles = filterAudio(categorizedAudio.foley);
  const filteredSfxFiles = filterAudio(categorizedAudio.sfx);
  const filteredOtherAudioFiles = filterAudio(categorizedAudio.other);
  const filtered = filterAssets(typeFiltered);
  const filteredImageAssets = filterImages(imageAssets);
  const filteredVideoAssets = filterVideos(videoAssets);

  const isCameraMode = mode === "camera";
  const isTimelineMode = mode === "timeline";
  const handleShotClick = (shot: any) => {
    if (isCameraMode) {
      setSelectedShotId(shot.id);
    } else if (isTimelineMode) {
      handleAddShotToTimeline(shot);
    }
  };

  return (
    <>
    <div
      className={`px-3 pb-3 pt-1 overflow-y-auto h-full ${fileDragOver ? "ring-2 ring-inset ring-studio-accent bg-studio-accent/5" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setFileDragOver(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFileDragOver(false); }}
      onDrop={async (e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setFileDragOver(false);
        const files = Array.from(e.dataTransfer.files);
        // Images open a dialog each, so only one can be handled at a time.
        let imageTaken = false;
        for (const file of files) {
          const check = checkMediaFile(file, "image", "video", "audio");
          if (check.ok && check.kind === "image") {
            if (imageTaken) { toast.info(`Skipped “${file.name}”`, "Add images one at a time."); continue; }
            imageTaken = true;
          }
          await handleUploadFile(file);
        }
      }}
    >
      {/* Search + upload */}
      <div className="mb-4 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-studio-muted" />
          <input
            type="search"
            aria-label="Search library"
            value={timelineSearch}
            onChange={(e) => setTimelineSearch(e.target.value)}
            placeholder="Search…"
            className="w-full bg-studio-panel border border-studio-border rounded-lg pl-8 pr-2 py-1.5 text-xs text-studio-text focus:outline-none focus:border-studio-accent"
          />
        </div>
        <button
          onClick={() => universalFileRef.current?.click()}
          disabled={universalUploading}
          title="Upload an image, video or audio file. You can also drop it here."
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-studio-border bg-studio-panel px-2.5 text-xs font-medium text-studio-text hover:border-studio-accent/50 hover:text-studio-accentHover disabled:opacity-60"
        >
          {universalUploading ? <Loader2 aria-hidden className="w-3.5 h-3.5 animate-spin" /> : <Upload aria-hidden className="w-3.5 h-3.5" />}
          {universalUploading ? "Uploading…" : "Upload"}
        </button>
        <input ref={universalFileRef} type="file" aria-label="Upload file" accept={acceptFor("image", "video", "audio")} onChange={handleUniversalUpload} className="hidden" />
      </div>

      {/* ===== ASSETS (characters, locations, props, etc.) ===== */}
      <div className="mb-4">
        <button
          onClick={() => toggleSection("assets")}
          className="flex items-center gap-1.5 text-xs font-medium text-studio-text mb-2 w-full"
        >
          {expandedSections.assets ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          <ImageIcon className="w-3.5 h-3.5 text-studio-accent" />
          Assets ({filtered.length})
        </button>
        {expandedSections.assets && (
          <>
            <div className="flex flex-wrap gap-1 mb-2">
              {typeFilters.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-full transition-all ${
                    filter === f.id
                      ? "bg-studio-accent text-white"
                      : "bg-studio-border/50 text-studio-muted hover:text-studio-text hover:bg-studio-border"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {filtered.map((asset) => {
                const Icon = typeIcons[asset.type] || ImageIcon;
                const thumbUrl = getAssetThumbnailUrl(asset);
                const isSelected = selectedAssetId === asset.id;
                return (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/json", JSON.stringify({
                        id: asset.id,
                        type: asset.type,
                        name: asset.name,
                        primary_image: asset.primary_image,
                      }));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => setSelectedAssetId(isSelected ? null : asset.id)}
                    className={`group relative aspect-square rounded-xl overflow-hidden border-2 cursor-pointer transition-all ${
                      isSelected
                        ? "border-studio-accent ring-2 ring-studio-accent/30 scale-[1.02]"
                        : "border-transparent hover:border-studio-accent/40 hover:scale-[1.02]"
                    }`}
                  >
                    {thumbUrl ? (
                      <img src={thumbUrl} alt={asset.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-studio-bg">
                        <Icon className="w-8 h-8 text-studio-muted" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                    <div className="absolute bottom-0 left-0 right-0 p-1">
                      <p className="text-[11px] text-white font-medium truncate">{asset.name}</p>
                    </div>
                    <div className="absolute top-1 left-1 p-0.5 rounded-md bg-black/60 backdrop-blur-sm">
                      <Icon className="w-3 h-3 text-studio-accent" />
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); setSelectedAssetId(isSelected ? null : asset.id); }}
                      aria-label={`Open ${asset.name}`}
                      aria-pressed={isSelected}
                      className="absolute inset-0 rounded-xl"
                    />
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(asset.id); }}
                      aria-label={`Delete ${asset.name}`}
                      className="absolute top-1 right-1 p-1 rounded-full bg-black/60 backdrop-blur-sm hover:bg-studio-danger text-white transition-all"
                      title="Delete asset"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <SectionStatus
              loading={false}
              error={loadErrors.assets}
              empty={filtered.length > 0 ? null : timelineSearch || filter !== "all" ? "No matching assets" : "No assets yet. Upload an image or generate one."}
              onRetry={() => void refresh()}
            />
          </>
        )}
      </div>

      {selectedAsset && (
        <AssetDetailPanel projectId={projectId} asset={selectedAsset} />
      )}

        {/* ===== VIDEO CLIPS (by scene, includes uploaded) ===== */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <button
              onClick={() => toggleSection("videos")}
              className="flex items-center gap-1.5 text-xs font-medium text-studio-text w-full"
            >
              {expandedSections.videos ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              <Film className="w-3.5 h-3.5 text-studio-accent" />
              Video Clips ({shotsWithVideo.length + filteredVideoAssets.length})
            </button>
            <button
              onClick={handleCleanupStaleVideos}
              className="p-1 rounded hover:bg-studio-panelHover text-studio-muted hover:text-red-400 transition-colors shrink-0"
              title="Clean up missing video files"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          {expandedSections.videos && (
            <div className="space-y-2">
              {/* Uploaded videos pseudo-scene group (top) */}
              {filteredVideoAssets.length > 0 && (
                <div>
                  <p className="text-[11px] text-studio-muted uppercase tracking-wider px-2 mb-1">Uploaded ({filteredVideoAssets.length})</p>
                  <div className="space-y-1">
                    {filteredVideoAssets.map((video) => (
                      <div
                        key={video.filename}
                        onClick={() => handleAddVideoAssetToTimeline(video)}
                        className="group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-studio-border/40 cursor-pointer transition-all"
                      >
                        <div className="w-8 h-8 rounded bg-studio-bg flex items-center justify-center shrink-0">
                          <Video className="w-4 h-4 text-sky-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-studio-text truncate">{video.filename}</p>
                          <p className="text-[11px] text-studio-muted">{(video.size_bytes / 1024 / 1024).toFixed(1)} MB{video.duration_seconds ? ` · ${video.duration_seconds.toFixed(1)}s` : ""}</p>
                        </div>
                        <button
                          onClick={(e) => { e.stopPropagation(); setPreviewTake({ path: getVideoAssetUrl(video.video_url), id: video.filename, model_id: "uploaded", shotName: video.filename }); }}
                          className="p-1.5 rounded hover:bg-studio-accent/20 text-studio-muted hover:text-studio-accent opacity-100 transition-all shrink-0"
                          title="Preview video"
                        >
                          <Play className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDeleteVideoAsset(video); }}
                          aria-label={`Delete ${video.filename}`}
                          className="p-1.5 rounded hover:bg-red-500/20 text-studio-muted hover:text-red-400 opacity-100 transition-all shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <AddButton label={`Add ${video.filename} to timeline`} onClick={() => void handleAddVideoAssetToTimeline(video)} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Generated video clips grouped by scene */}
              {Object.entries(videoByScene).map(([sceneId, sceneShots]) => {
                const filtered = filterShots(sceneShots);
                if (filtered.length === 0) return null;
                const collapsed = isSceneCollapsed("videos", sceneId);
                return (
                  <div key={sceneId}>
                    <button
                      onClick={() => toggleScene("videos", sceneId)}
                      className="flex items-center gap-1 w-full px-2 mb-1 text-[11px] text-studio-muted uppercase tracking-wider hover:text-studio-text transition-colors"
                    >
                      {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      {getSceneName(sceneId)} ({filtered.length})
                    </button>
                    {!collapsed && (
                    <div className="space-y-1">
                      {filtered.map((shot) => {
                        const takes = shot.video_takes || [];
                        const isExpanded = expandedTakes[shot.id];
                        const hasMultipleTakes = takes.length > 1;
                        return (
                          <div key={shot.id}>
                            <div
                              onClick={() => isCameraMode ? setSelectedShotId(shot.id) : hasMultipleTakes ? setExpandedTakes((prev) => ({ ...prev, [shot.id]: !prev[shot.id] })) : handleAddShotToTimeline(shot)}
                              className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-all ${
                                isCameraMode && selectedShotId === shot.id
                                  ? "bg-studio-accent/20 ring-1 ring-studio-accent/40"
                                  : "hover:bg-studio-border/40"
                              }`}
                            >
                              <div className="w-8 h-8 rounded overflow-hidden bg-studio-bg shrink-0 relative">
                                {shot.frame_image_path && (
                                  <img src={shot.frame_image_path} alt="" className="w-full h-full object-cover" />
                                )}
                                <div className="absolute bottom-0 right-0 bg-studio-accent rounded-tl px-0.5">
                                  <Video className="w-2.5 h-2.5 text-white" />
                                </div>
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs text-studio-text truncate">{shot.name}</p>
                                <p className="text-[11px] text-studio-muted">
                                  {hasMultipleTakes ? `${takes.length} takes` : "Video"}
                                </p>
                              </div>
                              {hasMultipleTakes && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setExpandedTakes((prev) => ({ ...prev, [shot.id]: !prev[shot.id] })); }}
                                  className="p-0.5 text-studio-muted shrink-0"
                                >
                                  {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                                </button>
                              )}
                              <button
                                onClick={(e) => { e.stopPropagation(); const activeTake = takes.find((t: any) => t.selected) || takes[0]; if (activeTake) setPreviewTake({ path: activeTake.path, id: activeTake.id, model_id: activeTake.model_id, shotName: shot.name }); }}
                                className="p-1.5 rounded hover:bg-studio-accent/20 text-studio-muted hover:text-studio-accent opacity-100 transition-all shrink-0"
                                title="Preview video"
                              >
                                <Play className="w-3 h-3" />
                              </button>
                              {isCameraMode
                                ? <AddButton icon={Camera} label={`Use ${shot.name} in Camera`} onClick={() => setSelectedShotId(shot.id)} />
                                : <AddButton label={`Add ${shot.name} to timeline`} onClick={() => void handleAddShotToTimeline(shot)} />}
                            </div>
                            {/* Expanded takes */}
                            {hasMultipleTakes && isExpanded && (
                              <div className="ml-4 mt-1 space-y-1 border-l border-studio-border pl-2">
                                {takes.map((take: any) => (
                                  <div
                                    key={take.id}
                                    className="group flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-studio-border/40 cursor-pointer transition-all"
                                  >
                                    <div className="w-6 h-6 rounded bg-studio-bg flex items-center justify-center shrink-0">
                                      {take.selected ? (
                                        <Check className="w-3 h-3 text-studio-accent" />
                                      ) : (
                                        <Video className="w-3 h-3 text-studio-muted" />
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-[11px] text-studio-text truncate">Take {take.id}</p>
                                      <p className="text-[10px] text-studio-muted">{take.model_id}</p>
                                    </div>
                                    {!take.selected && (
                                      <button
                                        onClick={(e) => { e.stopPropagation(); handleSelectTakeInLibrary(shot.id, take.id); }}
                                        className="p-1.5 rounded hover:bg-studio-accent/20 text-studio-muted hover:text-studio-accent opacity-100 transition-all shrink-0"
                                        title="Select as active"
                                      >
                                        <Check className="w-3 h-3" />
                                      </button>
                                    )}
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setPreviewTake({ path: take.path, id: take.id, model_id: take.model_id, shotName: shot.name }); }}
                                      className="p-1.5 rounded hover:bg-studio-accent/20 text-studio-muted hover:text-studio-accent opacity-100 transition-all shrink-0"
                                      title="Preview"
                                    >
                                      <Video className="w-3 h-3" />
                                    </button>
                                    {!isCameraMode && (
                                      <button
                                        onClick={(e) => { e.stopPropagation(); handleAddTakeToTimeline(shot, take); }}
                                        className="p-1.5 rounded hover:bg-studio-accent/20 text-studio-muted hover:text-studio-accent opacity-100 transition-all shrink-0"
                                        title="Send to timeline"
                                      >
                                        <Send className="w-3 h-3" />
                                      </button>
                                    )}
                                    <button
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        if (await confirmDialog({ title: `Delete take ${take.id}?`, body: `It is removed from “${shot.name}”. This can’t be undone.`, confirmLabel: "Delete Take", danger: true })) {
                                          void handleDeleteTakeInLibrary(shot.id, take.id);
                                        }
                                      }}
                                      className="p-1.5 rounded hover:bg-red-500/20 text-studio-muted hover:text-red-400 opacity-100 transition-all shrink-0"
                                      title="Delete take"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </div>
                );
              })}
              <SectionStatus
                loading={videoAssetsLoading && videoAssets.length === 0}
                error={loadErrors.videos}
                empty={filterShots(shotsWithVideo).length + filteredVideoAssets.length > 0 ? null : timelineSearch ? "No matching clips" : "No video clips yet"}
                onRetry={() => void loadVideoAssets()}
              />
            </div>
          )}
        </div>

        {/* ===== STORYBOARD FRAMES (by scene) ===== */}
        <div className="mb-4">
          <button
            onClick={() => toggleSection("frames")}
            className="flex items-center gap-1.5 text-xs font-medium text-studio-text mb-2 w-full"
          >
            {expandedSections.frames ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            <Clapperboard className="w-3.5 h-3.5 text-sky-400" />
            Storyboard Frames ({shotsWithFramesOnly.length})
          </button>
          {expandedSections.frames && (
            <div className="space-y-2">
              {Object.entries(framesByScene).map(([sceneId, sceneShots]) => {
                const filtered = filterShots(sceneShots);
                if (filtered.length === 0) return null;
                const collapsed = isSceneCollapsed("frames", sceneId);
                return (
                  <div key={sceneId}>
                    <button
                      onClick={() => toggleScene("frames", sceneId)}
                      className="flex items-center gap-1 w-full px-2 mb-1 text-[11px] text-studio-muted uppercase tracking-wider hover:text-studio-text transition-colors"
                    >
                      {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      {getSceneName(sceneId)} ({filtered.length})
                    </button>
                    {!collapsed && (
                    <div className="space-y-1">
                      {filtered.map((shot) => (
                        <div
                          key={shot.id}
                          onClick={() => handleShotClick(shot)}
                          className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-all ${
                            isCameraMode && selectedShotId === shot.id
                              ? "bg-studio-accent/20 ring-1 ring-studio-accent/40"
                              : "hover:bg-studio-border/40"
                          }`}
                        >
                          <div className="w-8 h-8 rounded overflow-hidden bg-studio-bg shrink-0">
                            <img src={shot.frame_image_path} alt="" className="w-full h-full object-cover" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs text-studio-text truncate">{shot.name}</p>
                            <p className="text-[11px] text-studio-muted">{isCameraMode ? "Frame" : "Frame (5s hold)"}</p>
                          </div>
                          {isCameraMode
                            ? <AddButton icon={Camera} label={`Use ${shot.name} in Camera`} onClick={() => setSelectedShotId(shot.id)} />
                            : <AddButton label={`Add frame ${shot.name} to timeline`} onClick={() => void handleAddShotToTimeline(shot)} />}
                        </div>
                      ))}
                    </div>
                    )}
                  </div>
                );
              })}
              <SectionStatus
                loading={false}
                empty={filterShots(shotsWithFramesOnly).length > 0 ? null : timelineSearch ? "No matching frames" : "No storyboard frames yet"}
                onRetry={() => void loadShots()}
              />
            </div>
          )}
        </div>

        {/* ===== IMAGES (uploaded — plates, graphics, hold frames) ===== */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <button
              onClick={() => toggleSection("images")}
              className="flex items-center gap-1.5 text-xs font-medium text-studio-text"
            >
              {expandedSections.images ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              <ImageIcon className="w-3.5 h-3.5 text-yellow-400" />
              Images ({filteredImageAssets.length})
            </button>
          </div>
          {expandedSections.images && (
            <div className="space-y-1">
              {filteredImageAssets.map((image) => (
                <div
                  key={image.filename}
                  onClick={() => handleAddImageToTimeline(image)}
                  className="group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-studio-border/40 cursor-pointer transition-all"
                >
                  <div className="w-8 h-8 rounded overflow-hidden bg-studio-bg shrink-0">
                    <img src={image.image_url} alt="" className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-studio-text truncate">{image.filename}</p>
                    <p className="text-[11px] text-studio-muted">{(image.size_bytes / 1024).toFixed(0)} KB · 5s hold</p>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDeleteImageAsset(image); }}
                    aria-label={`Delete ${image.filename}`}
                    className="p-1.5 rounded hover:bg-red-500/20 text-studio-muted hover:text-red-400 opacity-100 transition-all shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                  <AddButton label={`Add ${image.filename} to timeline`} onClick={() => void handleAddImageToTimeline(image)} />
                </div>
              ))}
              <SectionStatus
                loading={imageAssetsLoading && imageAssets.length === 0}
                error={loadErrors.images}
                empty={filteredImageAssets.length > 0 ? null : timelineSearch ? "No matching images" : "No uploaded images yet"}
                onRetry={() => void loadImageAssets()}
              />
            </div>
          )}
        </div>

        {/* ===== AUDIO ===== */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <button
              onClick={() => toggleSection("audio")}
              className="flex items-center gap-1.5 text-xs font-medium text-studio-text"
            >
              {expandedSections.audio ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              <Music className="w-3.5 h-3.5 text-emerald-400" />
              Audio ({audioFiles.length})
            </button>
          </div>
          {expandedSections.audio && (
            <div className="space-y-1">
              {filteredVoiceFiles.length > 0 && (
                <div className="mb-1">
                  <p className="text-[11px] text-studio-muted uppercase tracking-wider px-2 mb-0.5">Voice ({filteredVoiceFiles.length})</p>
                  {filteredVoiceFiles.map((item) => (
                    <AudioRow key={item.filename} item={item} onAdd={() => handleAddAudioToTimeline(item)} onDelete={() => handleDeleteAudioFile(item)} />
                  ))}
                </div>
              )}

              {filteredMusicFiles.length > 0 && (
                <div className="mb-1">
                  <p className="text-[11px] text-studio-muted uppercase tracking-wider px-2 mb-0.5">Music ({filteredMusicFiles.length})</p>
                  {filteredMusicFiles.map((item) => (
                    <AudioRow key={item.filename} item={item} onAdd={() => handleAddAudioToTimeline(item)} onDelete={() => handleDeleteAudioFile(item)} />
                  ))}
                </div>
              )}

              {filteredFoleyFiles.length > 0 && (
                <div className="mb-1">
                  <p className="text-[11px] text-studio-muted uppercase tracking-wider px-2 mb-0.5">Foley ({filteredFoleyFiles.length})</p>
                  {filteredFoleyFiles.map((item) => (
                    <AudioRow key={item.filename} item={item} onAdd={() => handleAddAudioToTimeline(item)} onDelete={() => handleDeleteAudioFile(item)} />
                  ))}
                </div>
              )}

              {filteredSfxFiles.length > 0 && (
                <div className="mb-1">
                  <p className="text-[11px] text-studio-muted uppercase tracking-wider px-2 mb-0.5">SFX ({filteredSfxFiles.length})</p>
                  {filteredSfxFiles.map((item) => (
                    <AudioRow key={item.filename} item={item} onAdd={() => handleAddAudioToTimeline(item)} onDelete={() => handleDeleteAudioFile(item)} />
                  ))}
                </div>
              )}

              {filteredOtherAudioFiles.length > 0 && (
                <div className="mb-1">
                  <p className="text-[11px] text-studio-muted uppercase tracking-wider px-2 mb-0.5">Other ({filteredOtherAudioFiles.length})</p>
                  {filteredOtherAudioFiles.map((item) => (
                    <AudioRow key={item.filename} item={item} onAdd={() => handleAddAudioToTimeline(item)} onDelete={() => handleDeleteAudioFile(item)} />
                  ))}
                </div>
              )}

              <SectionStatus
                loading={audioLoading && audioFiles.length === 0}
                error={loadErrors.audio}
                empty={filterAudio(audioFiles).length > 0 ? null : timelineSearch ? "No matching audio" : "No audio files yet"}
                onRetry={() => void loadAudioFiles()}
              />
            </div>
          )}
        </div>
      </div>

      {/* Video Preview Modal */}
      {previewTake && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-8"
          onClick={() => setPreviewTake(null)}
        >
          <div
            ref={previewDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of ${previewTake.shotName}`}
            tabIndex={-1}
            className="relative max-w-3xl w-full bg-studio-panel rounded-2xl overflow-hidden border border-studio-border outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3 border-b border-studio-border">
              <span className="min-w-0 truncate text-sm font-medium text-studio-text">
                {previewTake.model_id === "uploaded" ? previewTake.shotName : `${previewTake.shotName} · Take ${previewTake.id} · ${previewTake.model_id}`}
              </span>
              <button
                onClick={() => setPreviewTake(null)}
                aria-label="Close preview"
                className="shrink-0 rounded-lg p-1.5 text-studio-muted hover:bg-studio-panelHover hover:text-studio-text"
              >
                <X aria-hidden className="w-4 h-4" />
              </button>
            </div>
            <video
              src={previewTake.path}
              className="w-full max-h-[70vh]"
              controls
              autoPlay
              loop
            />
          </div>
        </div>
      )}

      {/* Create Asset Dialog (when image uploaded) */}
      {pendingImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={handleCancelCreateAsset}
        >
          <div
            ref={createDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-asset-title"
            tabIndex={-1}
            className="bg-studio-panel border border-studio-border rounded-xl shadow-2xl w-full max-w-md p-5 space-y-4 outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-studio-accent" />
              <h2 id="create-asset-title" className="text-sm font-semibold text-studio-text">Create Asset</h2>
            </div>
            {/* Preview */}
            <div className="rounded-lg overflow-hidden border border-studio-border">
              <img
                src={pendingImagePreviewUrl ?? undefined}
                alt="Preview of the selected image"
                className="w-full h-40 object-contain bg-studio-bg"
              />
            </div>
            {/* Name */}
            <div>
              <label htmlFor="new-asset-name" className="text-[11px] font-semibold text-studio-muted uppercase tracking-wider mb-1 block">
                Asset Name
              </label>
              <input
                id="new-asset-name"
                data-autofocus
                onKeyDown={(e) => { if (e.key === "Enter" && !universalUploading) handleConfirmCreateAsset(); }}
                value={pendingImageName}
                onChange={(e) => setPendingImageName(e.target.value)}
                className="w-full bg-studio-bg border border-studio-border rounded-lg px-2.5 py-1.5 text-xs text-studio-text focus:outline-none focus:border-studio-accent"
              />
            </div>
            {/* Type */}
            <div>
              <label className="text-[11px] font-semibold text-studio-muted uppercase tracking-wider mb-1 block">
                Type
              </label>
              <div className="flex flex-wrap gap-1">
                {typeFilters.filter((f) => f.id !== "all").map((f) => {
                  const Icon = typeIcons[f.id] || ImageIcon;
                  return (
                    <button
                      key={f.id}
                      onClick={() => setPendingImageType(f.id)}
                      className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-all border ${
                        pendingImageType === f.id
                          ? "bg-studio-accent/20 text-studio-accent border-studio-accent/40"
                          : "bg-studio-bg text-studio-muted border-studio-border hover:text-studio-text"
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {pendingImageError && (
              <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300 break-words">
                {pendingImageError}
              </p>
            )}
            {/* Actions */}
            <div className="flex gap-2 pt-1">
              <button
                onClick={handleConfirmCreateAsset}
                disabled={!pendingImageName.trim() || universalUploading}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 text-white text-xs rounded-lg font-medium transition-all"
              >
                {universalUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                {universalUploading ? "Saving…" : "Create Asset"}
              </button>
              <button
                onClick={handleQuickImageUpload}
                disabled={universalUploading}
                className="flex items-center justify-center gap-1.5 px-3 py-2 bg-studio-panel hover:bg-studio-border disabled:opacity-40 text-studio-text text-xs rounded-lg font-medium transition-all border border-studio-border"
                title="Save to Images only, without a name or type"
              >
                <Upload className="w-3.5 h-3.5" />
                Quick Upload
              </button>
              <button
                onClick={handleCancelCreateAsset}
                disabled={universalUploading}
                className="px-3 py-2 bg-studio-panel hover:bg-studio-border text-studio-muted hover:text-studio-text text-xs rounded-lg font-medium transition-all border border-studio-border"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
