"use client";

/**
 * DialoguePanel Component
 * 
 * Panel for generating character dialogue audio.
 * Allows text input and generates speech using the audio API.
 */

import { useState, useEffect, useRef } from "react";
import { useStudioStore } from "@/lib/store";
import {
  startAudioJob,
  getAudioStatus,
  getAudioUrl,
  uploadAudioReference,
  listAudioReferences,
  deleteAudioReference,
  listShots,
  Shot,
  uploadFoleyVideo,
  listFoleyVideos,
  FoleyVideo,
  listVideoAssets,
} from "@/lib/api";
import { confirmDialog, toast } from "@/lib/feedback";
import { acceptFor, checkMediaFile } from "@/lib/uploads";
import {
  Mic,
  Play,
  Pause,
  Loader2,
  Volume2,
  Music,
  StopCircle,
  Upload,
  Trash2,
  ChevronDown,
  AlertCircle,
  Waves,
} from "lucide-react";

// Foley prompt presets for sound effects
const FOLEY_PROMPT_PRESETS = [
  { label: "Footsteps", value: "footsteps walking on ground" },
  { label: "Running", value: "quick running footsteps" },
  { label: "Door", value: "door opening and closing" },
  { label: "Car Engine", value: "car engine running, vehicle sounds" },
  { label: "Wind", value: "wind blowing, air movement" },
  { label: "Rain", value: "rain falling, water droplets" },
  { label: "Thunder", value: "thunder rumbling, storm sounds" },
  { label: "Crowd", value: "crowd murmuring, people talking in background" },
  { label: "Birds", value: "birds chirping, nature sounds" },
  { label: "Ocean", value: "ocean waves, water splashing" },
  { label: "Fire", value: "fire crackling, flames burning" },
  { label: "Glass", value: "glass breaking, shattering" },
  { label: "Metal", value: "metal clanging, metallic sounds" },
  { label: "Cloth", value: "clothing rustling, fabric movement" },
  { label: "Fight", value: "punches, impacts, fighting sounds" },
];

// Music prompt presets organized by category
const MUSIC_PROMPT_PRESETS = {
  genre: [
    { label: "Cinematic Orchestra", value: "cinematic orchestral score" },
    { label: "Electronic/Synth", value: "electronic synth music" },
    { label: "Ambient", value: "ambient atmospheric soundscape" },
    { label: "Jazz", value: "smooth jazz" },
    { label: "Rock", value: "rock music with electric guitar" },
    { label: "Hip Hop Beat", value: "hip hop beat with drums" },
    { label: "Classical", value: "classical piano composition" },
    { label: "Lo-Fi", value: "lo-fi chill beats" },
    { label: "Epic Trailer", value: "epic trailer music with brass and percussion" },
    { label: "Horror/Tension", value: "dark tense horror music" },
  ],
  mood: [
    { label: "Uplifting", value: "uplifting and inspiring" },
    { label: "Melancholic", value: "melancholic and emotional" },
    { label: "Energetic", value: "energetic and fast-paced" },
    { label: "Calm/Peaceful", value: "calm and peaceful" },
    { label: "Suspenseful", value: "suspenseful and tense" },
    { label: "Romantic", value: "romantic and heartfelt" },
    { label: "Mysterious", value: "mysterious and intriguing" },
    { label: "Triumphant", value: "triumphant and victorious" },
    { label: "Sad/Somber", value: "sad and somber" },
    { label: "Playful", value: "playful and lighthearted" },
  ],
  instruments: [
    { label: "Piano", value: "piano" },
    { label: "Strings", value: "strings (violin, cello)" },
    { label: "Guitar", value: "acoustic guitar" },
    { label: "Electric Guitar", value: "electric guitar" },
    { label: "Drums", value: "drums and percussion" },
    { label: "Synth/Pads", value: "synthesizer pads" },
    { label: "Brass", value: "brass section (horns, trumpets)" },
    { label: "Woodwinds", value: "woodwinds (flute, clarinet)" },
    { label: "Bass", value: "bass guitar" },
    { label: "Choir/Vocals", value: "choir vocals" },
  ],
  tempo: [
    { label: "Slow (60-80 BPM)", value: "slow tempo around 70 BPM" },
    { label: "Medium (90-110 BPM)", value: "medium tempo around 100 BPM" },
    { label: "Fast (120-140 BPM)", value: "fast tempo around 130 BPM" },
    { label: "Very Fast (150+ BPM)", value: "very fast tempo around 160 BPM" },
  ],
};

interface AudioJob {
  jobId: string;
  status: "pending" | "processing" | "completed" | "failed";
  audioUrl: string | null;
  videoUrl: string | null;
  errorMessage: string | null;
}

interface DialoguePanelProps {
  projectId?: string;
}

export function DialoguePanel({ projectId = "default" }: DialoguePanelProps) {
  const { bumpAudioLibraryRefresh, activeAudioJobs, addActiveAudioJob, removeActiveAudioJob } = useStudioStore();

  const [audioTab, setAudioTab] = useState<"speech" | "music" | "foley">("speech");
  const [speechClipName, setSpeechClipName] = useState("");
  const [musicClipName, setMusicClipName] = useState("");
  const [foleyClipName, setFoleyClipName] = useState("");
  const [speechText, setSpeechText] = useState("");
  const [musicPrompt, setMusicPrompt] = useState("");
  const [musicLyrics, setMusicLyrics] = useState("");
  const [musicBackend, setMusicBackend] = useState<"comfy_audio" | "fal_music">("comfy_audio");
  const [foleyPrompt, setFoleyPrompt] = useState("");
  const [foleyNegativePrompt, setFoleyNegativePrompt] = useState("");
  const [foleyDuration, setFoleyDuration] = useState(10);
  const [foleyBackend, setFoleyBackend] = useState<"hunyuan_foley" | "fal_foley" | "replicate_foley">("hunyuan_foley");
  const [foleyVideoFilename, setFoleyVideoFilename] = useState("");
  const [foleyVideoUrl, setFoleyVideoUrl] = useState("");
  const [foleyVideoSource, setFoleyVideoSource] = useState<"library" | "upload" | "url">("library");
  const [availableVideos, setAvailableVideos] = useState<{ id: string; name: string; video_path: string }[]>([]);
  const [uploadedFoleyVideos, setUploadedFoleyVideos] = useState<FoleyVideo[]>([]);
  const [isUploadingFoleyVideo, setIsUploadingFoleyVideo] = useState(false);
  const [speechGenerator, setSpeechGenerator] = useState<"fish_speech" | "chatterbox_tts" | "fal_elevenlabs" | "fal_chatterbox_hd" | "fal_chatterbox">("fish_speech");
  const [elevenLabsVoice, setElevenLabsVoice] = useState("Rachel");
  const [musicDuration, setMusicDuration] = useState(10);
  const [referenceFilename, setReferenceFilename] = useState<string | null>(null);
  const [isUploadingReference, setIsUploadingReference] = useState(false);
  const [referenceLibrary, setReferenceLibrary] = useState<{ filename: string }[]>([]);
  const [speechJob, setSpeechJob] = useState<AudioJob | null>(null);
  const [musicJob, setMusicJob] = useState<AudioJob | null>(null);
  const [foleyJob, setFoleyJob] = useState<AudioJob | null>(null);
  const [isSubmittingSpeech, setIsSubmittingSpeech] = useState(false);
  const [isSubmittingMusic, setIsSubmittingMusic] = useState(false);
  const [isSubmittingFoley, setIsSubmittingFoley] = useState(false);
  const [activeAudioUrl, setActiveAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const shouldAutoPlayRef = useRef(false);
  const notifiedCompletedJobsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const refs = await listAudioReferences(projectId);
        if (cancelled) return;
        setReferenceLibrary((refs.files || []).map((f) => ({ filename: f.filename })));
      } catch (e) {
        if (!cancelled) toast.error("Couldn’t load reference voices", e);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Load available videos from shots + vault for foley
  useEffect(() => {
    let cancelled = false;
    const loadVideos = async () => {
      try {
        const [shotsRes, vaultRes] = await Promise.all([
          listShots(projectId),
          listVideoAssets(projectId),
        ]);
        if (cancelled) return;
        const shotVideos = (shotsRes as Shot[])
          .filter((s) => s.video_clip_path)
          .map((s) => ({
            id: s.id,
            name: s.name || `Shot ${s.sequence_order}`,
            video_path: s.video_clip_path!,
          }));
        const vaultVideos = (vaultRes.videos || []).map((v) => ({
          id: `vault_${v.filename}`,
          name: v.filename,
          video_path: v.video_url,
        }));
        // Deduplicate by filename (shot videos may also appear in vault)
        const seen = new Set<string>();
        const all = [...shotVideos, ...vaultVideos].filter((v) => {
          const fname = v.video_path?.split("/").pop() || v.video_path;
          if (seen.has(fname)) return false;
          seen.add(fname);
          return true;
        });
        setAvailableVideos(all);
      } catch (e) {
        if (!cancelled) toast.error("Couldn’t load videos", e);
      }
    };
    void loadVideos();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Load uploaded foley videos
  useEffect(() => {
    let cancelled = false;
    const loadUploadedVideos = async () => {
      try {
        const res = await listFoleyVideos(projectId);
        if (cancelled) return;
        setUploadedFoleyVideos(res.videos || []);
      } catch (e) {
        if (!cancelled) toast.error("Couldn’t load uploaded videos", e);
      }
    };
    void loadUploadedVideos();
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  
  // Resume polling for in-progress audio jobs when component mounts
  useEffect(() => {
    const jobs = useStudioStore.getState().activeAudioJobs;
    for (const job of jobs) {
      if (job.kind === "speech") {
        setSpeechJob({ jobId: job.job_id, status: "pending", audioUrl: null, videoUrl: null, errorMessage: null });
      } else if (job.kind === "music") {
        setMusicJob({ jobId: job.job_id, status: "pending", audioUrl: null, videoUrl: null, errorMessage: null });
      } else if (job.kind === "foley") {
        setFoleyJob({ jobId: job.job_id, status: "pending", audioUrl: null, videoUrl: null, errorMessage: null });
      }
    }
  }, []);

  // Poll for job status
  useEffect(() => {
    if (!speechJob) return;
    if (speechJob.status === "completed" || speechJob.status === "failed") return;
    
    let active = true;
    let speechPollErrors = 0;
    let speechTimer: ReturnType<typeof setTimeout> | null = null;
    const pollOnce = async () => {
      if (!active) return;
      try {
        const status = await getAudioStatus(speechJob.jobId);
        if (!active) return;
        speechPollErrors = 0;
        
        setSpeechJob({
          jobId: speechJob.jobId,
          status: status.status,
          audioUrl: status.audio_url || null,
          videoUrl: status.video_url || null,
          errorMessage: status.error_message || null,
        });
        if (status.status === "completed" || status.status === "failed") return;
      } catch (err) {
        if (!active) return;
        speechPollErrors++;
        console.error("Failed to poll speech status:", err);
        if (speechPollErrors >= 5) {
          speechTimer = null;
          setSpeechJob({
            jobId: speechJob.jobId,
            status: "failed",
            audioUrl: null,
            videoUrl: null,
            errorMessage: "Lost connection to backend while polling.",
          });
          return;
        }
      }
      speechTimer = setTimeout(pollOnce, 1000);
    };
    speechTimer = setTimeout(pollOnce, 1000);
    
    return () => { active = false; if (speechTimer !== null) clearTimeout(speechTimer); };
  }, [speechJob?.jobId, speechJob?.status === "completed" || speechJob?.status === "failed"]);

  useEffect(() => {
    if (!musicJob) return;
    if (musicJob.status === "completed" || musicJob.status === "failed") return;

    let active = true;
    let musicPollErrors = 0;
    let musicTimer: ReturnType<typeof setTimeout> | null = null;
    const pollOnce = async () => {
      if (!active) return;
      try {
        const status = await getAudioStatus(musicJob.jobId);
        if (!active) return;
        musicPollErrors = 0;
        setMusicJob({
          jobId: musicJob.jobId,
          status: status.status,
          audioUrl: status.audio_url || null,
          videoUrl: status.video_url || null,
          errorMessage: status.error_message || null,
        });
        if (status.status === "completed" || status.status === "failed") return;
      } catch (err) {
        if (!active) return;
        musicPollErrors++;
        console.error("Failed to poll music status:", err);
        if (musicPollErrors >= 5) {
          musicTimer = null;
          setMusicJob({
            jobId: musicJob.jobId,
            status: "failed",
            audioUrl: null,
            videoUrl: null,
            errorMessage: "Lost connection to backend while polling.",
          });
          return;
        }
      }
      musicTimer = setTimeout(pollOnce, 1000);
    };
    musicTimer = setTimeout(pollOnce, 1000);

    return () => { active = false; if (musicTimer !== null) clearTimeout(musicTimer); };
  }, [musicJob?.jobId, musicJob?.status === "completed" || musicJob?.status === "failed"]);

  useEffect(() => {
    if (!speechJob) return;
    if (speechJob.status === "completed" && speechJob.audioUrl) {
      if (!notifiedCompletedJobsRef.current.has(speechJob.jobId)) {
        notifiedCompletedJobsRef.current.add(speechJob.jobId);
        bumpAudioLibraryRefresh();
      }
    }
    if (speechJob.status === "completed" || speechJob.status === "failed") {
      removeActiveAudioJob(speechJob.jobId);
    }
  }, [speechJob, bumpAudioLibraryRefresh, removeActiveAudioJob]);

  useEffect(() => {
    if (!musicJob) return;
    if (musicJob.status === "completed" && musicJob.audioUrl) {
      if (!notifiedCompletedJobsRef.current.has(musicJob.jobId)) {
        notifiedCompletedJobsRef.current.add(musicJob.jobId);
        bumpAudioLibraryRefresh();
      }
    }
    if (musicJob.status === "completed" || musicJob.status === "failed") {
      removeActiveAudioJob(musicJob.jobId);
    }
  }, [musicJob, bumpAudioLibraryRefresh, removeActiveAudioJob]);

  // Poll foley job status
  useEffect(() => {
    if (!foleyJob || foleyJob.status === "completed" || foleyJob.status === "failed") return;

    let active = true;
    let foleyPollErrors = 0;
    let foleyTimer: ReturnType<typeof setTimeout> | null = null;
    const pollOnce = async () => {
      if (!active) return;
      try {
        const status = await getAudioStatus(foleyJob.jobId);
        if (!active) return;
        foleyPollErrors = 0;
        setFoleyJob({
          jobId: foleyJob.jobId,
          status: status.status,
          audioUrl: status.audio_url || null,
          videoUrl: status.video_url || null,
          errorMessage: status.error_message || null,
        });
        if (status.status === "completed" || status.status === "failed") return;
      } catch (err) {
        if (!active) return;
        foleyPollErrors++;
        console.error("Failed to poll foley status:", err);
        if (foleyPollErrors >= 5) {
          foleyTimer = null;
          setFoleyJob({
            jobId: foleyJob.jobId,
            status: "failed",
            audioUrl: null,
            videoUrl: null,
            errorMessage: "Lost connection to backend while polling.",
          });
          return;
        }
      }
      foleyTimer = setTimeout(pollOnce, 2000);
    };
    foleyTimer = setTimeout(pollOnce, 2000);

    return () => { active = false; if (foleyTimer !== null) clearTimeout(foleyTimer); };
  }, [foleyJob?.jobId, foleyJob?.status === "completed" || foleyJob?.status === "failed"]);

  useEffect(() => {
    if (!foleyJob) return;
    if (foleyJob.status === "completed" && foleyJob.audioUrl) {
      if (!notifiedCompletedJobsRef.current.has(foleyJob.jobId)) {
        notifiedCompletedJobsRef.current.add(foleyJob.jobId);
        bumpAudioLibraryRefresh();
      }
    }
    if (foleyJob.status === "completed" || foleyJob.status === "failed") {
      removeActiveAudioJob(foleyJob.jobId);
    }
  }, [foleyJob, bumpAudioLibraryRefresh, removeActiveAudioJob]);

  useEffect(() => {
    if (!activeAudioUrl) return;
    if (!audioRef.current) return;
    if (!shouldAutoPlayRef.current) return;
    shouldAutoPlayRef.current = false;

    const playPromise = audioRef.current.play();
    if (playPromise && typeof (playPromise as Promise<void>).catch === "function") {
      (playPromise as Promise<void>).catch((e: any) => {
        if (e?.name === "AbortError") return;
        toast.error("Can’t play this audio", e);
      });
    }
  }, [activeAudioUrl]);
  
  const handleGenerateSpeech = async () => {
    if (!speechText.trim()) {
      setError("Please enter dialogue text");
      return;
    }

    setIsSubmittingSpeech(true);
    setError(null);

    try {
      const isCloudTTS = speechGenerator.startsWith("fal_");
      const needsReference = speechGenerator === "chatterbox_tts" || speechGenerator === "fal_chatterbox_hd" || speechGenerator === "fal_chatterbox" || speechGenerator === "fish_speech";

      const response = await startAudioJob({
        project_id: projectId,
        clip_name: speechClipName.trim() || undefined,
        text: speechText,
        generator: speechGenerator,
        reference_audio_filename: needsReference ? (referenceFilename || undefined) : undefined,
        voice_id: speechGenerator === "fal_elevenlabs" ? elevenLabsVoice : undefined,
        use_mock: false,
      });

      setSpeechJob({
        jobId: response.job_id,
        status: "pending",
        audioUrl: null,
        videoUrl: null,
        errorMessage: null,
      });
      addActiveAudioJob({ job_id: response.job_id, kind: "speech" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate speech");
    } finally {
      setIsSubmittingSpeech(false);
    }
  };

  const handleGenerateMusic = async () => {
    if (!musicPrompt.trim()) {
      setError("Please enter a music prompt");
      return;
    }

    setIsSubmittingMusic(true);
    setError(null);

    try {
      const response = await startAudioJob({
        project_id: projectId,
        clip_name: musicClipName.trim() || undefined,
        text: musicPrompt,
        generator: musicBackend,
        duration_seconds: musicDuration,
        lyrics: musicLyrics.trim() || undefined,
        use_mock: false,
      });

      setMusicJob({
        jobId: response.job_id,
        status: "pending",
        audioUrl: null,
        videoUrl: null,
        errorMessage: null,
      });
      addActiveAudioJob({ job_id: response.job_id, kind: "music" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate music");
    } finally {
      setIsSubmittingMusic(false);
    }
  };

  const handleGenerateFoley = async () => {
    if (!foleyPrompt.trim()) {
      setError("Please enter a foley prompt describing the sound effects");
      return;
    }
    const isCloud = foleyBackend === "fal_foley" || foleyBackend === "replicate_foley";
    if (isCloud) {
      if (!foleyVideoUrl.trim()) {
        setError("Cloud foley engines require a public video URL. Switch to the local ComfyUI engine to use a local video file.");
        return;
      }
    } else if (!foleyVideoFilename.trim()) {
      setError("Please enter the video filename for foley generation");
      return;
    }

    setIsSubmittingFoley(true);
    setError(null);

    try {
      const response = await startAudioJob({
        project_id: projectId,
        clip_name: foleyClipName.trim() || undefined,
        text: foleyPrompt,
        generator: foleyBackend,
        input_video_filename: !isCloud ? foleyVideoFilename.trim() : undefined,
        input_video_url: isCloud ? foleyVideoUrl.trim() : undefined,
        negative_prompt: foleyNegativePrompt.trim() || undefined,
        duration_seconds: foleyDuration,
        use_mock: false,
      });

      setFoleyJob({
        jobId: response.job_id,
        status: "pending",
        audioUrl: null,
        videoUrl: null,
        errorMessage: null,
      });
      addActiveAudioJob({ job_id: response.job_id, kind: "foley" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate foley");
    } finally {
      setIsSubmittingFoley(false);
    }
  };
  
  // Handle audio playback
  const handlePlayPause = (audioUrl: string) => {
    if (!audioRef.current) return;

    const isSame = activeAudioUrl === audioUrl;

    if (isSame && isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
      return;
    }

    // If switching source, defer play until after React updates <audio src=...>
    if (!isSame) {
      shouldAutoPlayRef.current = true;
      setActiveAudioUrl(audioUrl);
      return;
    }

    const playPromise = audioRef.current.play();
    if (playPromise && typeof (playPromise as Promise<void>).catch === "function") {
      (playPromise as Promise<void>).catch((e: any) => {
        if (e?.name === "AbortError") return;
        toast.error("Can’t play this audio", e);
      });
    }
  };
  
  const handleStop = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setIsPlaying(false);
    }
  };
  
  const label = "text-[11px] font-semibold text-studio-muted uppercase tracking-wider mb-1.5 block";
  const input = "w-full px-3 py-2.5 bg-studio-panel border border-studio-border rounded-lg text-sm text-studio-text focus:outline-none focus:border-studio-accent transition-colors";
  const textarea = "w-full px-3 py-2.5 bg-studio-panel border border-studio-border rounded-lg text-sm text-studio-text focus:outline-none focus:border-studio-accent resize-none transition-colors";

  const renderStatusBadge = (job: AudioJob | null) => {
    if (!job) return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-studio-border/50 text-studio-muted">Idle</span>;
    if (job.status === "pending") return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">Queued</span>;
    if (job.status === "processing") {
      return (
        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 inline-flex items-center gap-1">
          <Loader2 className="w-2.5 h-2.5 animate-spin" />
          Generating
        </span>
      );
    }
    if (job.status === "completed") return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-green-500/10 text-green-400 border border-green-500/20">Ready</span>;
    return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20">Failed</span>;
  };

  const renderAudioControls = (job: AudioJob | null) => {
    if (job?.status === "completed" && job.audioUrl) {
      return (
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => handlePlayPause(job.audioUrl!)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-studio-accent/10 hover:bg-studio-accent/20 text-studio-accent transition-colors"
            title={isPlaying && activeAudioUrl === job.audioUrl ? "Pause" : "Play"}
          >
            {isPlaying && activeAudioUrl === job.audioUrl ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            onClick={handleStop}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-studio-panel hover:bg-studio-border/40 text-studio-muted hover:text-studio-text transition-colors"
            title="Stop"
          >
            <StopCircle className="w-4 h-4" />
          </button>
        </div>
      );
    }
    return null;
  };

  const AUDIO_TABS = [
    { id: "speech" as const, label: "Speech", icon: Mic, enabled: true },
    { id: "music" as const, label: "Music", icon: Music, enabled: true },
    { id: "foley" as const, label: "Foley", icon: Waves, enabled: true },
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-2xl mx-auto p-6">
        {/* ===== Tab Bar ===== */}
        <div className="flex gap-1 mb-5 p-1 bg-studio-panel rounded-xl border border-studio-border">
          {AUDIO_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = audioTab === tab.id;
            const tabJob = tab.id === "speech" ? speechJob : tab.id === "music" ? musicJob : foleyJob;
            const hasResult = tabJob?.status === "completed";
            return (
              <button
                key={tab.id}
                onClick={() => { if (tab.enabled) { setAudioTab(tab.id); setError(null); } }}
                disabled={!tab.enabled}
                className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  !tab.enabled
                    ? "text-studio-muted/40 cursor-not-allowed"
                    : isActive
                      ? "bg-studio-accent text-white shadow-md shadow-studio-accent/20"
                      : "text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
                {!tab.enabled && <span className="text-[10px] opacity-60">soon</span>}
                {tab.enabled && hasResult && (
                  <span className={`w-1.5 h-1.5 rounded-full ${isActive ? "bg-white/70" : "bg-green-400"}`} />
                )}
              </button>
            );
          })}
        </div>

        {/* ===== Error Alert ===== */}
        {error && (
          <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <p className="text-xs text-red-400">{error}</p>
          </div>
        )}

        {/* ===== Speech Tab ===== */}
        {audioTab === "speech" && (
          <div className="space-y-5">
            {/* Status + playback header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {renderStatusBadge(speechJob)}
                {speechJob?.status === "failed" && speechJob.errorMessage && (
                  <span className="text-xs text-red-400 truncate max-w-[300px]">{speechJob.errorMessage}</span>
                )}
              </div>
              {renderAudioControls(speechJob)}
            </div>

            {/* Engine + Clip Name */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={label}>Engine</label>
                <select aria-label="Engine" value={speechGenerator} onChange={(e) => setSpeechGenerator(e.target.value as any)} className={input}>
                  <optgroup label="Local">
                    <option value="fish_speech">Fish Speech (Replicate)</option>
                    <option value="chatterbox_tts">Chatterbox TTS (ComfyUI)</option>
                  </optgroup>
                  <optgroup label="Cloud (Fal.ai)">
                    <option value="fal_elevenlabs">ElevenLabs v3 (Fal)</option>
                    <option value="fal_chatterbox_hd">Chatterbox HD (Fal)</option>
                    <option value="fal_chatterbox">Chatterbox OSS (Fal)</option>
                  </optgroup>
                </select>
              </div>
              <div>
                <label className={label}>Clip Name <span className="opacity-50 normal-case">(optional)</span></label>
                <input aria-label="Clip Name (optional)"
                  value={speechClipName}
                  onChange={(e) => setSpeechClipName(e.target.value)}
                  placeholder="e.g. Narrator Line 1"
                  className={input}
                />
              </div>
            </div>

            {/* ElevenLabs Voice Selector */}
            {speechGenerator === "fal_elevenlabs" && (
              <div>
                <label className={label}>Voice</label>
                <select aria-label="Voice" value={elevenLabsVoice} onChange={(e) => setElevenLabsVoice(e.target.value)} className={input}>
                  <option value="Rachel">Rachel</option>
                  <option value="Aria">Aria</option>
                  <option value="Roger">Roger</option>
                  <option value="Sarah">Sarah</option>
                  <option value="Laura">Laura</option>
                  <option value="Charlie">Charlie</option>
                  <option value="George">George</option>
                  <option value="Callum">Callum</option>
                  <option value="River">River</option>
                  <option value="Liam">Liam</option>
                  <option value="Charlotte">Charlotte</option>
                  <option value="Alice">Alice</option>
                  <option value="Matilda">Matilda</option>
                  <option value="Will">Will</option>
                  <option value="Jessica">Jessica</option>
                  <option value="Eric">Eric</option>
                  <option value="Chris">Chris</option>
                  <option value="Brian">Brian</option>
                  <option value="Daniel">Daniel</option>
                  <option value="Lily">Lily</option>
                  <option value="Bill">Bill</option>
                </select>
                <p className="mt-1.5 text-[11px] text-studio-muted">
                  Pre-built ElevenLabs voices. Use inline tags like [excited], [whispers], [laughs] in your text for emotion control.
                </p>
              </div>
            )}

            {/* Reference Voice (Fish Speech + Chatterbox support voice cloning) */}
            {(speechGenerator === "fish_speech" || speechGenerator === "chatterbox_tts" || speechGenerator === "fal_chatterbox_hd" || speechGenerator === "fal_chatterbox") && (
              <div className="p-4 bg-studio-bg rounded-xl border border-studio-border space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-studio-muted uppercase tracking-wider">Reference Voice</label>
                  <span className={"text-[11px] font-medium px-2 py-0.5 rounded-full " + (referenceFilename ? "bg-green-500/10 text-green-400" : "bg-studio-border/50 text-studio-muted")}>
                    {isUploadingReference ? "Uploading…" : referenceFilename ? "Selected" : "None"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-studio-muted mb-1 block">Voice Library</label>
                    <select aria-label="Voice Library"
                      value={referenceFilename || ""}
                      onChange={(e) => setReferenceFilename(e.target.value || null)}
                      className={input}
                      disabled={isUploadingReference}
                    >
                      <option value="">None</option>
                      {referenceLibrary.map((r) => (
                        <option key={r.filename} value={r.filename}>{r.filename}</option>
                      ))}
                    </select>
                    {referenceFilename && (
                      <button
                        onClick={async () => {
                          if (!referenceFilename) return;
                          const ok = await confirmDialog({ title: `Delete the voice “${referenceFilename}”?`, body: "This can’t be undone.", confirmLabel: "Delete Voice", danger: true });
                          if (!ok) return;
                          setIsUploadingReference(true);
                          setError(null);
                          try {
                            await deleteAudioReference(projectId, referenceFilename);
                            setReferenceLibrary((prev) => prev.filter((p) => p.filename !== referenceFilename));
                            setReferenceFilename(null);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Failed to delete reference audio");
                          } finally {
                            setIsUploadingReference(false);
                          }
                        }}
                        disabled={!referenceFilename || isUploadingReference}
                        className="mt-2 text-xs text-studio-muted hover:text-red-400 inline-flex items-center gap-1 transition-colors"
                        type="button"
                      >
                        <Trash2 className="w-3 h-3" /> Delete selected
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="text-[11px] text-studio-muted mb-1 block">Upload New</label>
                    <div className="relative">
                      <input aria-label="Upload New"
                        type="file"
                        accept={acceptFor("audio")}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (!f) return;
                          const check = checkMediaFile(f, "audio");
                          if (!check.ok) { setError(`Can’t add “${f.name}”. ${check.reason}`); return; }
                          setIsUploadingReference(true);
                          setError(null);
                          try {
                            const res = await uploadAudioReference(projectId, f);
                            setReferenceFilename(res.filename);
                            setReferenceLibrary((prev) => [{ filename: res.filename }, ...prev.filter((p) => p.filename !== res.filename)]);
                          } catch (err) {
                            setReferenceFilename(null);
                            setError(err instanceof Error ? err.message : "Failed to upload reference audio");
                          } finally {
                            setIsUploadingReference(false);
                          }
                        }}
                        className="hidden"
                        id="ref-voice-upload"
                        disabled={isUploadingReference}
                      />
                      <label
                        htmlFor="ref-voice-upload"
                        className="flex items-center justify-center gap-2 h-10 px-3 rounded-lg border border-dashed border-studio-border hover:border-studio-accent/50 text-xs text-studio-muted hover:text-studio-accent cursor-pointer transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {isUploadingReference ? "Uploading…" : "Choose file"}
                      </label>
                    </div>
                    <p className="mt-1.5 text-[11px] text-studio-muted">
                      {speechGenerator === "chatterbox_tts"
                        ? "Uploaded to ComfyUI for voice cloning"
                        : speechGenerator === "fish_speech"
                          ? "Sent to Fish Speech for voice cloning"
                          : "Uploaded to Fal.ai for voice cloning"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Dialogue Text */}
            <div>
              <label className={label}>Dialogue Text</label>
              <textarea aria-label="Dialogue Text"
                value={speechText}
                onChange={(e) => setSpeechText(e.target.value)}
                placeholder="Enter the dialogue you want to generate…"
                rows={4}
                className={textarea}
                disabled={isSubmittingSpeech || speechJob?.status === "processing"}
              />
            </div>

            {/* Generate */}
            <button
              onClick={handleGenerateSpeech}
              disabled={isSubmittingSpeech || speechJob?.status === "processing" || !speechText.trim()}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-medium transition-all"
            >
              {isSubmittingSpeech || speechJob?.status === "processing" ? (
                <><Loader2 className="w-5 h-5 animate-spin" /> Generating…</>
              ) : (
                <><Volume2 className="w-5 h-5" /> Generate Speech</>
              )}
            </button>
          </div>
        )}

        {/* ===== Music Tab ===== */}
        {audioTab === "music" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {renderStatusBadge(musicJob)}
                {musicJob?.status === "failed" && musicJob.errorMessage && (
                  <span className="text-xs text-red-400 truncate max-w-[300px]">{musicJob.errorMessage}</span>
                )}
              </div>
              {renderAudioControls(musicJob)}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={label}>Engine</label>
                <select aria-label="Engine"
                  value={musicBackend}
                  onChange={(e) => setMusicBackend(e.target.value as "comfy_audio" | "fal_music")}
                  className={input}
                  disabled={isSubmittingMusic || musicJob?.status === "processing"}
                >
                  <option value="comfy_audio">MiniMax Music 3 (ComfyUI - Local)</option>
                  <option value="fal_music">MiniMax Music 3 (Fal - Cloud)</option>
                </select>
              </div>
              <div>
                <label className={label}>Clip Name <span className="opacity-50 normal-case">(optional)</span></label>
                <input aria-label="Clip Name (optional)"
                  value={musicClipName}
                  onChange={(e) => setMusicClipName(e.target.value)}
                  placeholder="e.g. Opening Theme"
                  className={input}
                />
              </div>
            </div>

            {/* Duration */}
            <div>
              <label className={label}>Duration</label>
              <div className="flex items-center gap-3">
                <input aria-label="Duration"
                  type="range"
                  min={1}
                  max={60}
                  value={musicDuration}
                  onChange={(e) => setMusicDuration(Number(e.target.value) || 10)}
                  className="flex-1 accent-studio-accent"
                />
                <span className="text-sm text-studio-text font-medium w-16 text-right">{musicDuration}s</span>
              </div>
            </div>

            {/* Prompt builder */}
            <div className="p-4 bg-studio-bg rounded-xl border border-studio-border space-y-3">
              <label className="text-xs font-semibold text-studio-muted uppercase tracking-wider">Prompt Builder</label>
              <div className="flex flex-wrap gap-2">
                {([
                  { group: "Genre", items: MUSIC_PROMPT_PRESETS.genre },
                  { group: "Mood", items: MUSIC_PROMPT_PRESETS.mood },
                  { group: "Instruments", items: MUSIC_PROMPT_PRESETS.instruments },
                  { group: "Tempo", items: MUSIC_PROMPT_PRESETS.tempo },
                ] as const).map(({ group, items }) => (
                  <div key={group} className="relative">
                    <select
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val) setMusicPrompt((prev) => prev.trim() ? `${prev.trim()}, ${val}` : val);
                        e.target.selectedIndex = 0;
                      }}
                      className="h-8 pl-3 pr-8 text-xs rounded-lg border border-studio-border bg-studio-panel text-studio-text appearance-none cursor-pointer hover:border-studio-accent/50 transition-colors"
                      disabled={isSubmittingMusic || musicJob?.status === "processing"}
                    >
                      <option value="">{group}</option>
                      {items.map((p) => (
                        <option key={p.value} value={p.value}>{p.label}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-studio-muted pointer-events-none" />
                  </div>
                ))}
                {musicPrompt && (
                  <button
                    onClick={() => setMusicPrompt("")}
                    className="h-8 px-3 text-xs rounded-lg border border-studio-border bg-studio-panel text-studio-muted hover:text-red-400 hover:border-red-400/30 transition-colors"
                    type="button"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Prompt textarea */}
            <div>
              <label className={label}>Prompt</label>
              <textarea aria-label="Prompt"
                value={musicPrompt}
                onChange={(e) => setMusicPrompt(e.target.value)}
                placeholder="Describe the music you want… (use the prompt builder above or type directly)"
                rows={3}
                className={textarea}
                disabled={isSubmittingMusic || musicJob?.status === "processing"}
              />
            </div>

            {/* Lyrics textarea */}
            <div>
              <label className={label}>Lyrics <span className="opacity-50 normal-case">(optional)</span></label>
              <textarea aria-label="Lyrics (optional)"
                value={musicLyrics}
                onChange={(e) => setMusicLyrics(e.target.value)}
                placeholder="[Verse]&#10;Lyrics for your song…&#10;&#10;[Chorus]&#10;Leave empty for instrumental"
                rows={4}
                className={textarea}
                disabled={isSubmittingMusic || musicJob?.status === "processing"}
              />
            </div>

            <button
              onClick={handleGenerateMusic}
              disabled={isSubmittingMusic || musicJob?.status === "processing" || !musicPrompt.trim()}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-medium transition-all"
            >
              {isSubmittingMusic || musicJob?.status === "processing" ? (
                <><Loader2 className="w-5 h-5 animate-spin" /> Generating…</>
              ) : (
                <><Music className="w-5 h-5" /> Generate Music</>
              )}
            </button>
          </div>
        )}

        {/* ===== Foley Tab ===== */}
        {audioTab === "foley" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {renderStatusBadge(foleyJob)}
                {foleyJob?.status === "failed" && foleyJob.errorMessage && (
                  <span className="text-xs text-red-400 truncate max-w-[300px]">{foleyJob.errorMessage}</span>
                )}
              </div>
              {renderAudioControls(foleyJob)}
            </div>

            {/* Video result preview */}
            {foleyJob?.status === "completed" && foleyJob.videoUrl && (
              <div className="rounded-xl border border-studio-border overflow-hidden bg-black">
                <video
                  src={getAudioUrl(foleyJob.videoUrl)}
                  controls
                  className="w-full max-h-[280px] object-contain"
                />
                <div className="p-2.5 bg-studio-panel text-xs text-studio-muted flex items-center justify-between">
                  <span>Video with Foley Audio</span>
                  <a
                    href={getAudioUrl(foleyJob.videoUrl)}
                    download
                    className="text-studio-accent hover:text-white transition-colors font-medium"
                  >
                    Download
                  </a>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={label}>Engine</label>
                <select aria-label="Engine"
                  value={foleyBackend}
                  onChange={(e) => setFoleyBackend(e.target.value as "hunyuan_foley" | "fal_foley" | "replicate_foley")}
                  className={input}
                  disabled={isSubmittingFoley || foleyJob?.status === "processing"}
                >
                  <option value="hunyuan_foley">HunyuanVideo Foley (ComfyUI - Local)</option>
                  <option value="fal_foley">HunyuanVideo Foley (Fal - Cloud)</option>
                  <option value="replicate_foley">HunyuanVideo Foley (Replicate - Cloud)</option>
                </select>
              </div>
              <div>
                <label className={label}>Clip Name <span className="opacity-50 normal-case">(optional)</span></label>
                <input aria-label="Clip Name (optional)"
                  value={foleyClipName}
                  onChange={(e) => setFoleyClipName(e.target.value)}
                  placeholder="e.g. Scene 1 Ambience"
                  className={input}
                />
              </div>
            </div>

            {/* Duration */}
            <div>
              <label className={label}>Duration</label>
              <div className="flex items-center gap-3">
                <input aria-label="Duration"
                  type="range"
                  min={1}
                  max={30}
                  value={foleyDuration}
                  onChange={(e) => setFoleyDuration(Number(e.target.value) || 10)}
                  className="flex-1 accent-studio-accent"
                />
                <span className="text-sm text-studio-text font-medium w-16 text-right">{foleyDuration}s</span>
              </div>
            </div>

            {/* Video Source */}
            <div>
              <label className={label}>Video Source</label>
              <div className="flex gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => { setFoleyVideoSource("library"); setFoleyVideoFilename(""); setFoleyVideoUrl(""); }}
                  className={`flex-1 h-9 text-xs font-medium rounded-lg border transition-colors ${
                    foleyVideoSource === "library"
                      ? "border-studio-accent bg-studio-accent/10 text-studio-accent"
                      : "border-studio-border bg-studio-panel text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
                  }`}
                >
                  From Library
                </button>
                <button
                  type="button"
                  onClick={() => { setFoleyVideoSource("upload"); setFoleyVideoFilename(""); setFoleyVideoUrl(""); }}
                  className={`flex-1 h-9 text-xs font-medium rounded-lg border transition-colors ${
                    foleyVideoSource === "upload"
                      ? "border-studio-accent bg-studio-accent/10 text-studio-accent"
                      : "border-studio-border bg-studio-panel text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
                  }`}
                >
                  Upload New
                </button>
                <button
                  type="button"
                  onClick={() => { setFoleyVideoSource("url"); setFoleyVideoFilename(""); setFoleyVideoUrl(""); }}
                  className={`flex-1 h-9 text-xs font-medium rounded-lg border transition-colors ${
                    foleyVideoSource === "url"
                      ? "border-studio-accent bg-studio-accent/10 text-studio-accent"
                      : "border-studio-border bg-studio-panel text-studio-muted hover:text-studio-text hover:bg-studio-panelHover"
                  }`}
                >
                  Public URL
                </button>
              </div>

              {foleyVideoSource === "url" && (
                <div className="space-y-2">
                  <input
                    value={foleyVideoUrl}
                    onChange={(e) => setFoleyVideoUrl(e.target.value)}
                    placeholder="https://example.com/video.mp4"
                    className={input}
                    disabled={isSubmittingFoley || foleyJob?.status === "processing"}
                  />
                  <p className="text-[11px] text-studio-muted">
                    Cloud foley engines (Fal/Replicate) require a publicly accessible video URL
                  </p>
                </div>
              )}

              {foleyVideoSource === "library" && (
                <div className="relative">
                  <select
                    value={foleyVideoFilename}
                    onChange={(e) => setFoleyVideoFilename(e.target.value)}
                    className="w-full h-10 pl-3 pr-8 text-sm rounded-lg border border-studio-border bg-studio-panel text-studio-text appearance-none cursor-pointer hover:border-studio-accent/50 transition-colors"
                    disabled={isSubmittingFoley || foleyJob?.status === "processing"}
                  >
                    <option value="">Select a video…</option>
                    {availableVideos.filter((v) => v.id.startsWith("vault_")).length > 0 && (
                      <optgroup label="Vault Videos">
                        {availableVideos.filter((v) => v.id.startsWith("vault_")).map((v) => (
                          <option key={v.id} value={v.video_path?.split("/").pop() || v.video_path}>
                            {v.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {availableVideos.filter((v) => !v.id.startsWith("vault_")).length > 0 && (
                      <optgroup label="Shot Videos">
                        {availableVideos.filter((v) => !v.id.startsWith("vault_")).map((v) => (
                          <option key={v.id} value={v.video_path?.split("/").pop() || v.video_path}>
                            {v.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {uploadedFoleyVideos.length > 0 && (
                      <optgroup label="Uploaded Videos">
                        {uploadedFoleyVideos.map((v) => (
                          <option key={v.filename} value={v.filename}>{v.filename}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-studio-muted pointer-events-none" />
                </div>
              )}

              {foleyVideoSource === "upload" && (
                <div className="space-y-2">
                  <div className="relative">
                    <input
                      type="file"
                      accept={acceptFor("video")}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        const check = checkMediaFile(file, "video");
                        if (!check.ok) { setError(`Can’t add “${file.name}”. ${check.reason}`); return; }
                        setIsUploadingFoleyVideo(true);
                        setError(null);
                        try {
                          const result = await uploadFoleyVideo(projectId, file);
                          setFoleyVideoFilename(result.filename);
                          const res = await listFoleyVideos(projectId);
                          setUploadedFoleyVideos(res.videos || []);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "Failed to upload video");
                        } finally {
                          setIsUploadingFoleyVideo(false);
                        }
                      }}
                      className="hidden"
                      id="foley-video-upload"
                      disabled={isSubmittingFoley || foleyJob?.status === "processing" || isUploadingFoleyVideo}
                    />
                    <label
                      htmlFor="foley-video-upload"
                      className="flex items-center justify-center gap-2 h-10 px-3 rounded-lg border border-dashed border-studio-border hover:border-studio-accent/50 text-sm text-studio-muted hover:text-studio-accent cursor-pointer transition-colors"
                    >
                      <Upload className="w-4 h-4" />
                      {isUploadingFoleyVideo ? "Uploading…" : "Choose video file"}
                    </label>
                  </div>
                  {foleyVideoFilename && !isUploadingFoleyVideo && (
                    <div className="text-xs text-green-400 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                      Using: {foleyVideoFilename}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Input Video Preview */}
            {foleyVideoFilename && foleyVideoSource !== "url" && (
              <div className="p-3 bg-studio-bg rounded-xl border border-studio-border">
                <video
                  src={
                    availableVideos.find((v) => (v.video_path?.split("/").pop() || v.video_path) === foleyVideoFilename)?.video_path
                    || `/assets/${projectId}/foley_videos/${foleyVideoFilename}`
                  }
                  controls
                  className="w-full rounded-lg max-h-48"
                  key={foleyVideoFilename}
                />
              </div>
            )}

            {/* Sound presets */}
            <div className="p-4 bg-studio-bg rounded-xl border border-studio-border space-y-3">
              <label className="text-xs font-semibold text-studio-muted uppercase tracking-wider">Sound Presets</label>
              <div className="flex flex-wrap gap-2">
                <div className="relative">
                  <select
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) setFoleyPrompt((prev) => prev.trim() ? `${prev.trim()}, ${val}` : val);
                      e.target.selectedIndex = 0;
                    }}
                    className="h-8 pl-3 pr-8 text-xs rounded-lg border border-studio-border bg-studio-panel text-studio-text appearance-none cursor-pointer hover:border-studio-accent/50 transition-colors"
                    disabled={isSubmittingFoley || foleyJob?.status === "processing"}
                  >
                    <option value="">Add Sound…</option>
                    {FOLEY_PROMPT_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-studio-muted pointer-events-none" />
                </div>
                {foleyPrompt && (
                  <button
                    onClick={() => setFoleyPrompt("")}
                    className="h-8 px-3 text-xs rounded-lg border border-studio-border bg-studio-panel text-studio-muted hover:text-red-400 hover:border-red-400/30 transition-colors"
                    type="button"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Prompt */}
            <div>
              <label className={label}>Foley Prompt</label>
              <textarea aria-label="Foley Prompt"
                value={foleyPrompt}
                onChange={(e) => setFoleyPrompt(e.target.value)}
                placeholder="Describe the sound effects for the video… (e.g., footsteps on gravel, wind blowing, door creaking)"
                rows={3}
                className={textarea}
                disabled={isSubmittingFoley || foleyJob?.status === "processing"}
              />
            </div>

            {/* Negative Prompt */}
            <div>
              <label className={label}>Negative Prompt <span className="opacity-50 normal-case">(optional)</span></label>
              <input aria-label="Negative Prompt (optional)"
                value={foleyNegativePrompt}
                onChange={(e) => setFoleyNegativePrompt(e.target.value)}
                placeholder="e.g., noisy, harsh, crash, bang"
                className={input}
                disabled={isSubmittingFoley || foleyJob?.status === "processing"}
              />
            </div>

            <button
              onClick={handleGenerateFoley}
              disabled={isSubmittingFoley || foleyJob?.status === "processing" || !foleyPrompt.trim() || !foleyVideoFilename.trim()}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-studio-accent hover:bg-studio-accentHover disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-medium transition-all"
            >
              {isSubmittingFoley || foleyJob?.status === "processing" ? (
                <><Loader2 className="w-5 h-5 animate-spin" /> Generating…</>
              ) : (
                <><Waves className="w-5 h-5" /> Generate Foley</>
              )}
            </button>
          </div>
        )}
      </div>

      <audio
        ref={audioRef}
        src={activeAudioUrl ? getAudioUrl(activeAudioUrl) : undefined}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />
    </div>
  );
}
