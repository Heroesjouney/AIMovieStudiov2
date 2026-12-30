const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const schema = require('../../../.agents/skills/aimovie-cli/references/openapi.json');

const routes = Object.entries(schema.paths).flatMap(([path, methods]) => {
  const parts = path.split('/').filter(Boolean);
  return Object.entries(methods).map(([method, operation]) => ({
    method: method.toUpperCase(),
    operationId: operation.operationId,
    parts,
    statusModel: operation.operationId.includes('status')
      ? operation.parameters?.find(({ name }) => name === 'model_id')?.schema.default : undefined,
  }));
}).sort((a, b) => a.parts.filter((part) => part.startsWith('{')).length
  - b.parts.filter((part) => part.startsWith('{')).length);

function matchRoute(method, path) {
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const route = routes.find((candidate) => candidate.method === method
    && candidate.parts.length === parts.length
    && candidate.parts.every((part, index) => part === parts[index] || part.startsWith('{')));
  if (!route) return null;
  const params = Object.fromEntries(route.parts.flatMap((part, index) =>
    part.startsWith('{') ? [[part.slice(1, -1), parts[index]]] : []));
  return { operationId: route.operationId, params, statusModel: route.statusModel };
}

function findOrFail(map, key) {
  if (!map.has(key)) throw Object.assign(new Error('Not found'), { status: 404 });
  return map.get(key);
}

// An engine that only says that it runs and which files its loaders see. Generation goes through the fake studio.
async function startEngine(engine) {
  const server = createServer((request, response) => {
    const [, endpoint, name] = decodeURIComponent(request.url).split('/');
    const found = endpoint === 'object_info' && engine.nodes[name];
    const allowed = !engine.token || request.headers.authorization === 'Bearer ' + engine.token;
    engine.tokens.push(request.headers.authorization ?? null);
    response.statusCode = !engine.running ? 503 : allowed ? 200 : 401;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(!allowed ? {} : endpoint === 'system_stats' ? { system: { comfyui_version: 'test' }, devices: [] }
      : found ? { [name]: found } : {}));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

// With `engine: true` the studio also gets a generation engine on this computer. A host name instead of true is the
// name by which the studio knows this computer.
async function startFakeStudio({ drivers = {}, comfyConfig = {}, engine: withEngine = false, now = () => new Date() } = {}) {
  const engine = { running: true, nodes: {}, tokens: [] };
  const engineServer = withEngine ? await startEngine(engine) : null;
  if (engineServer) comfyConfig = { url: `http://${withEngine === true ? '127.0.0.1' : withEngine}:${engineServer.address().port}`, ...comfyConfig };
  const progressDir = await mkdtemp(join(tmpdir(), 'aimovie-fake-'));
  const projects = new Map();
  const scenes = new Map();
  const shots = new Map();
  const assets = new Map();
  const timelines = new Map();
  const media = new Map();
  const jobs = new Map();
  const scripts = [];
  const responses = new Map();
  const requests = [];
  let stopPromise;

  function rows(map, projectId) {
    if (!map.has(projectId)) map.set(projectId, new Map());
    return map.get(projectId);
  }

  function resource(type, map, request) {
    const { method, params, query, body } = request;
    const projectId = params.project_id ?? body?.project_id ?? query.project_id;
    // Like the studio, even a read makes the folder of a project that does not exist.
    if (!projects.has(projectId)) projects.set(projectId, { id: projectId, name: projectId });
    const collection = rows(map, projectId);
    const id = params[type + '_id'];
    switch (method) {
      case 'GET':
        if (id) return findOrFail(collection, id);
        return [...collection.values()].filter((item) => !query.scene_id || item.scene_id === query.scene_id);
      case 'POST': {
        const item = { ...body, id: randomUUID(), project_id: projectId, created_at: studioDate() };
        if (type === 'shot') {
          item.video_takes = [];
          item.status = 'draft';
        }
        collection.set(item.id, item);
        return item;
      }
      case 'PUT': {
        const item = findOrFail(collection, id);
        Object.assign(item, body);
        return item;
      }
      case 'DELETE':
        findOrFail(collection, id);
        collection.delete(id);
        return { status: 'deleted' };
    }
  }

  // A folder without a project file has no date of its own, so the studio gives another one each time.
  let undated = 0;
  function projectView(project) {
    return {
      ...project,
      created_at: project.created_at ?? new Date(now().getTime() + (undated += 1)).toISOString(),
      asset_count: rows(assets, project.id).size,
      shot_count: rows(shots, project.id).size,
    };
  }

  // Like the real studio, a failed extraction leaves the previous frame file in place.
  const extraction = { works: true };
  const versions = new WeakMap();
  function etag(content) {
    if (!versions.has(content)) versions.set(content, randomUUID());
    return '"' + versions.get(content) + '"';
  }

  function listFiles(projectId, folder, describe) {
    const prefix = `/assets/${projectId}/${folder}/`;
    return [...media.keys()].filter((file) => file.startsWith(prefix))
      .map((file) => ({ filename: file.split('/').at(-1), ...describe?.(file) }));
  }
  const fileLists = {
    list_images: ['images', 'images', (file) => ({ image_url: file })],
    list_videos: ['videos', 'videos', (file) => ({ video_url: file })],
    list_audio_files: ['files', 'audio', (file) => ({ audio_url: file })],
    list_audio_references: ['files', 'audio_references'],
    list_foley_videos: ['videos', 'foley_videos'],
    list_renders: ['renders', 'renders', (file) => ({ video_url: file })],
  };

  // Like the real studio, a saved library image gets its description later, in the background.
  const captions = new Set();
  function saveGenerated({ project_id: projectId, image_url, asset_type: type, name, description, prompt, asset_id: known }) {
    const collection = rows(assets, projectId);
    const id = known ?? randomUUID();
    const primary_image = `/assets/${projectId}/${id}/primary.png`;
    const asset = known ? findOrFail(collection, id) : { id, project_id: projectId, type, name, description: description ?? prompt };
    Object.assign(asset, { primary_image, thumbnail: primary_image, updated_at: studioDate() });
    collection.set(id, asset);
    media.set(primary_image, Buffer.from(image_url));
    captions.add(asset);
    return asset;
  }
  // The studio writes UTC times without a zone.
  function studioDate(delay = 0) {
    return new Date(now().getTime() + delay).toISOString().replace('Z', '');
  }
  function finishCaptions(text, delay) {
    for (const asset of captions) Object.assign(asset, { description: text, updated_at: studioDate(delay) });
    captions.clear();
  }

  function pickTake(shot, take) {
    if (!extraction.works) return;
    shot.last_frame_path = `/assets/${shot.project_id}/shots/${shot.id}/last_frame.png`;
    media.set(shot.last_frame_path, Buffer.from(take.id));
  }

  // Each driver keeps its own jobs, so a check through another model finds nothing.
  function poll(jobId, model) {
    const job = jobs.get(jobId);
    if (!job || (model && job.model && job.model !== model)) return { status: 'failed', error: 'Job not found' };
    const state = { ...job.states[Math.min(job.checks++, job.states.length - 1)] };
    if (state.status === 'completed' && !state.empty && job.kind === 'video') {
      if (!job.take) {
        const { project_id: project, shot_id: id, model_id } = job.input;
        const shot = findOrFail(rows(shots, project), id);
        const takeId = randomUUID();
        const takePath = `/assets/${project}/shots/${id}/${takeId}.mp4`;
        const selected = shot.video_takes.length === 0;
        job.take = { id: takeId, path: takePath, model_id, selected };
        shot.video_takes.push(job.take);
        media.set(takePath, Buffer.from(takeId));
        pickTake(shot, job.take);
        if (selected) {
          shot.video_clip_path = takePath;
          shot.status = 'video_generated';
        }
      }
      state.video_url ??= job.take.path;
    }
    delete state.empty;
    return state;
  }

  function handle(request) {
    const { operationId, method, params, query, body } = request;
    if (responses.has(operationId)) return responses.get(operationId)(request);
    if (operationId.startsWith('health_check_')) return { status: 'ok' };
    if (operationId.startsWith('root_')) return { status: 'ok' };
    if (operationId.startsWith('list_projects_')) return [...projects.values()].map(projectView);
    if (operationId.startsWith('create_project_')) {
      // Like the studio: only the same name is refused, and other names that shorten to a taken ID get a number.
      const base = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
      let id = base;
      for (let number = 2; projects.has(id); number += 1) {
        if (projects.get(id).name.trim().toLowerCase() === body.name.trim().toLowerCase()) {
          throw Object.assign(new Error('Project already exists'), { status: 409 });
        }
        id = `${base}_${number}`;
      }
      const project = { ...body, id, created_at: now().toISOString() };
      projects.set(id, project);
      return projectView(project);
    }
    if (operationId.startsWith('get_project_')) return projectView(findOrFail(projects, params.project_id));
    if (operationId.startsWith('delete_project_')) {
      const id = params.project_id;
      findOrFail(projects, id);
      for (const map of [projects, scenes, shots, assets, timelines]) map.delete(id);
      for (const path of media.keys()) if (path.startsWith(`/assets/${id}/`)) media.delete(path);
      return { status: 'deleted', project_id: id };
    }
    if (operationId.startsWith('save_generated_image_')) return saveGenerated(body);
    if (/^(upload_image|save_image_from_url)_/.test(operationId)) {
      const image_url = `/assets/${query.project_id ?? 'forest'}/images/saved.png`;
      media.set(image_url, Buffer.from('saved'));
      return { image_url };
    }
    const files = fileLists[operationId.split('_api_')[0]];
    if (files) {
      const projectId = params.project_id ?? query.project_id;
      return { project_id: projectId, [files[0]]: listFiles(projectId, files[1], files[2]) };
    }
    if (operationId.startsWith('add_reference_asset_')) {
      const scene = findOrFail(rows(scenes, params.project_id), params.scene_id);
      scene.reference_assets = [...(scene.reference_assets ?? []).filter(({ asset_id: id }) => id !== body.asset_id), body];
      return scene;
    }
    if (operationId.startsWith('sync_recipe_to_shots_')) {
      const { reference_assets: references = [] } = findOrFail(rows(scenes, params.project_id), params.scene_id);
      const synced = [...rows(shots, params.project_id).values()].filter(({ scene_id }) => scene_id === params.scene_id);
      for (const shot of synced) shot.assets = structuredClone(references);
      return { status: 'ok', updated_count: synced.length };
    }
    if (operationId.startsWith('reorder_shots_')) {
      const collection = rows(shots, params.project_id);
      const ordered = [...body.filter((id) => collection.has(id)), ...[...collection.keys()].filter((id) => !body.includes(id))];
      shots.set(params.project_id, new Map(ordered.map((id) => [id, collection.get(id)])));
      return { status: 'ok', count: ordered.length };
    }
    if (operationId.startsWith('get_previs_scene_')) return { project_id: params.project_id, scene: null };
    if (operationId.startsWith('get_timeline_')) {
      return timelines.get(params.project_id) ?? {
        projectId: params.project_id, fps: 24,
        format: { aspectRatio: '16:9', width: 1920, height: 1080 },
        videoTracks: [], audioTracks: [],
      };
    }
    if (operationId.startsWith('save_timeline_')) {
      timelines.set(params.project_id, body);
      return body;
    }
    if (operationId.startsWith('select_video_take_') || operationId.startsWith('delete_video_take_')) {
      const { project_id: project, shot_id: id, take_id: takeId } = { ...query, ...body };
      const shot = findOrFail(rows(shots, project), id);
      const take = shot.video_takes.find(({ id }) => id === takeId);
      if (!take) throw Object.assign(new Error('Take not found'), { status: 404 });
      if (method === 'DELETE') {
        shot.video_takes = shot.video_takes.filter(({ id }) => id !== takeId);
        media.delete(take.path);
        if (take.selected) shot.video_clip_path = null;
        return { status: 'deleted', take_id: takeId };
      }
      for (const item of shot.video_takes) item.selected = item === take;
      pickTake(shot, take);
      shot.video_clip_path = take.path;
      return { status: 'selected', take_id: takeId, video_clip_path: take.path };
    }
    if (params.job_id && /status/.test(operationId)) return poll(params.job_id, query.model_id ?? request.statusModel);
    const generation = /^(generate_(shot_frame|shot_video|retake|long_take|shot_variation|camera_angles|image|asset_sheet|character_sheet|turnaround_sheet|tts)|start_audio_job|render_timeline)_/.exec(operationId);
    if (generation) {
      const kind = /shot_video|retake|long_take/.test(operationId) ? 'video' : 'generic';
      const job_id = randomUUID();
      jobs.set(job_id, {
        kind, input: { ...params, ...query, ...body }, checks: 0,
        model: operationId.startsWith('generate_turnaround_sheet_') ? 'qwen_image_edit' : body?.model_id ?? query.model_id,
        states: scripts.shift() ?? [{ status: 'processing' }],
      });
      return { job_id, status: 'pending' };
    }
    if (operationId.startsWith('get_all_drivers_')) return drivers;
    const driverType = /^get_(image|video|audio)_drivers_/.exec(operationId);
    if (driverType) return drivers[driverType[1]] ?? [];
    if (operationId.startsWith('get_comfy_config_')) return comfyConfig;
    for (const [type, map] of [['scene', scenes], ['shot', shots], ['asset', assets]]) {
      if (new RegExp(`^(list_${type}s|(create|get|update|delete)_${type})_api_${type}s_`).test(operationId)) {
        return resource(type, map, request);
      }
    }
    throw Object.assign(new Error(`No fake response for ${operationId}`), { status: 501 });
  }

  const server = createServer(async (incoming, response) => {
    try {
      const url = new URL(incoming.url, 'http://127.0.0.1');
      const method = incoming.method;
      const path = url.pathname;
      if (path === '/openapi.json' && method === 'GET') {
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify(schema));
        return;
      }
      const route = matchRoute(method, path);
      const request = {
        method, path, operationId: route?.operationId ?? null,
        params: route?.params ?? {}, query: Object.fromEntries(url.searchParams),
        client: incoming.headers['x-aimovie-client'], contentType: incoming.headers['content-type'],
        ...(route?.statusModel ? { statusModel: route.statusModel } : {}),
      };
      requests.push(request);
      // Like the studio, an address names the file as it is on disk.
      const content = !route && (method === 'GET' || method === 'HEAD') && (media.get(path) ?? media.get(decodeURIComponent(path)));
      if (content) {
        response.setHeader('ETag', etag(content));
        response.end(method === 'HEAD' ? undefined : content);
        return;
      }
      if (!route) throw Object.assign(new Error('Not found'), { status: 404 });
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      if (chunks.length) {
        const raw = Buffer.concat(chunks);
        request.body = incoming.headers['content-type']?.includes('application/json')
          ? JSON.parse(raw) : raw;
      }
      const result = await handle(request);
      if (Buffer.isBuffer(result)) {
        response.end(result);
        return;
      }
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(result));
    } catch (error) {
      response.statusCode = error.status ?? 500;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ detail: error.message }));
    }
  });

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    await rm(progressDir, { recursive: true, force: true });
    throw error;
  }
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, progressDir, requests, projects, scenes, shots, assets, timelines, media, extraction, finishCaptions, engine,
    count: (operationId) => requests.filter((request) => request.operationId === operationId).length,
    restart: () => jobs.clear(),
    respond: (operationId, responder) => responses.set(operationId, responder),
    scriptJob(states) {
      if (!Array.isArray(states) || states.length === 0) throw new TypeError('Expected at least one job state');
      scripts.push(structuredClone(states));
    },
    run(script, args = [], { env, ...options } = {}) {
      return new Promise((resolve, reject) => {
        execFile(process.execPath, [script, ...args], {
          ...options, env: { ...process.env, ...env, AIMOVIE_URL: url, AIMOVIE_PROGRESS_DIR: progressDir },
        }, (error, stdout, stderr) => {
          if (error && typeof error.code !== 'number') reject(error);
          else resolve({ stdout, stderr, code: error?.code ?? 0 });
        });
      });
    },
    stop() {
      if (!stopPromise) {
        stopPromise = new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
          server.closeAllConnections();
          engineServer?.close();
          engineServer?.closeAllConnections();
        }).finally(() => rm(progressDir, { recursive: true, force: true }));
      }
      return stopPromise;
    },
  };
}

module.exports = { startFakeStudio };
