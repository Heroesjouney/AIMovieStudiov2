"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Film, Plus, Trash2, ArrowRight, FolderOpen, Clock, Loader2 } from "lucide-react";
import { listProjects, createProject, deleteProject, type ProjectResponse } from "@/lib/api";
import { useAuth } from "@/lib/useAuth";
import { UserMenu } from "@/components/UserMenu";
import { confirmDialog, errorText, toast } from "@/lib/feedback";

// Backend returns `id` but we use `project_id` in the frontend for consistency
interface ProjectItem {
  id: string;
  name: string;
  description: string;
  created_at: string;
  asset_count: number;
  shot_count: number;
}

export default function ProjectsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null); // loading the list
  const [createError, setCreateError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/");
    }
  }, [user, authLoading, router]);

  const loadProjects = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listProjects();
      setProjects(res as ProjectItem[]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleCreate = async () => {
    if (creating) return;
    if (!newName.trim()) {
      setCreateError("Enter a project name.");
      document.getElementById("project-name")?.focus();
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await createProject(newName.trim(), newDesc.trim() || undefined);
      setNewName("");
      setNewDesc("");
      setShowCreate(false);
      router.push(`/project/${(res as ProjectItem).id}`);
    } catch (err) {
      setCreateError(errorText(err));
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (projectId: string, name: string) => {
    if (!(await confirmDialog({ title: `Delete “${name}”?`, body: "All its scenes, shots, images, video and audio are deleted. This can’t be undone.", confirmLabel: "Delete Project", danger: true }))) return;
    setDeletingId(projectId);
    try {
      await deleteProject(projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      toast.success(`Deleted “${name}”`);
    } catch (err) {
      toast.error(`Couldn’t delete “${name}”`, err);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <main className="min-h-screen px-4 py-8 sm:px-8 sm:py-12">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-studio-accent/10 border border-studio-accent/20">
              <Film className="w-5 h-5 text-studio-accent" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">Projects</h1>
              <p className="text-xs text-studio-muted">Manage your AI movie projects</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <UserMenu />
            <button
              onClick={() => setShowCreate(!showCreate)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-studio-accent hover:bg-studio-accentHover text-white rounded-lg text-sm font-medium transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Project
            </button>
          </div>
        </div>

        {showCreate && (
          <div className="mb-6 p-5 bg-studio-panel border border-studio-border rounded-xl">
            <h2 className="text-sm font-semibold mb-4">Create New Project</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label htmlFor="project-name" className="text-[11px] font-medium text-studio-muted mb-1 block">Name</label>
                <input
                  id="project-name"
                  autoComplete="off"
                  autoFocus
                  aria-invalid={!!createError}
                  aria-describedby={createError ? "create-error" : undefined}
                  value={newName}
                  onChange={(e) => { setNewName(e.target.value); setCreateError(null); }}
                  placeholder="My Awesome Film…"
                  className="w-full px-3 py-2 bg-studio-bg border border-studio-border rounded-lg text-sm focus:outline-none focus:border-studio-accent"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreate();
                  }}
                />
              </div>
              <div>
                <label htmlFor="project-description" className="text-[11px] font-medium text-studio-muted mb-1 block">Description (optional)</label>
                <input
                  id="project-description"
                  autoComplete="off"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="A short description…"
                  className="w-full px-3 py-2 bg-studio-bg border border-studio-border rounded-lg text-sm focus:outline-none focus:border-studio-accent"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreate();
                  }}
                />
              </div>
            </div>
            {createError && <p id="create-error" role="alert" className="mb-4 text-xs text-red-400 break-words">{createError}</p>}
            <div className="flex gap-2">
              <button
                onClick={handleCreate}
                disabled={creating}
                className="px-4 py-2 bg-studio-accent hover:bg-studio-accentHover disabled:bg-studio-border disabled:text-studio-muted text-white rounded-lg text-sm font-medium transition-colors"
              >
                {creating ? "Creating…" : "Create Project"}
              </button>
              <button
                onClick={() => {
                  setShowCreate(false);
                  setNewName("");
                  setNewDesc("");
                  setCreateError(null);
                }}
                className="px-4 py-2 bg-studio-bg hover:bg-studio-border border border-studio-border text-studio-text rounded-lg text-sm transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-4 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            <p className="min-w-0 break-words">Couldn’t load your projects. {error}</p>
            <button onClick={() => void loadProjects()} className="shrink-0 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium hover:bg-red-500/20">Try Again</button>
          </div>
        )}

        {loading ? (
          <div role="status" aria-label="Loading projects" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => <div key={i} className="h-48 rounded-xl border border-studio-border shimmer" />)}
          </div>
        ) : error ? null : projects.length === 0 ? (
          <div className="text-center py-16">
            <FolderOpen className="w-12 h-12 text-studio-muted/30 mx-auto mb-4" />
            <p className="text-studio-muted text-sm mb-2">No projects yet</p>
            <p className="text-studio-muted text-xs">Create your first project to start planning a film.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((project) => (
              <div
                key={project.id}
                className="group p-5 bg-studio-panel hover:bg-studio-panel/80 rounded-xl border border-studio-border hover:border-studio-accent/30 transition-all hover:translate-y-[-2px]"
              >
                <Link href={`/project/${project.id}`} className="block">
                  <div className="flex items-start justify-between mb-3">
                    <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-studio-accent/10">
                      <Film className="w-5 h-5 text-studio-accent" />
                    </div>
                    <ArrowRight className="w-4 h-4 text-studio-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <h3 className="text-sm font-semibold mb-1 truncate">{project.name}</h3>
                  {project.description && (
                    <p className="text-xs text-studio-muted line-clamp-2 mb-3">{project.description}</p>
                  )}
                  <div className="flex items-center gap-1 text-[11px] text-studio-muted">
                    <Clock className="w-3 h-3" />
                    {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(project.created_at))}
                    <span aria-hidden>·</span> {project.shot_count} shot{project.shot_count === 1 ? "" : "s"}
                  </div>
                </Link>
                <div className="mt-3 pt-3 border-t border-studio-border/50 flex justify-end">
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      handleDelete(project.id, project.name);
                    }}
                    disabled={deletingId === project.id}
                    className="-m-1.5 rounded-lg p-2 text-studio-muted hover:bg-red-500/10 hover:text-red-400 transition-colors"
                    title="Delete project"
                    aria-label={`Delete ${project.name}`}
                  >
                    {deletingId === project.id ? <Loader2 aria-hidden className="w-4 h-4 animate-spin" /> : <Trash2 aria-hidden className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
