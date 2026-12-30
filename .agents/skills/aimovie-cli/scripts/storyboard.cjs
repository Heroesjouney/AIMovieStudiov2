'use strict';

function shotRecipe(shot) {
  const recipe = shot.generation_recipe ?? {};
  const params = recipe.params ?? {};
  const {width=1344,height=768,cfg,steps,horizontal_angle,vertical_angle,zoom,composition_preset,
    prompt_override,loras,checkpoint_override,megapixels} = params;
  return {
    shot_id:shot.id, prompt:params.user_prompt ?? (shot.description || recipe.resolved_prompt || shot.name),
    model_id:recipe.model_id, negative_prompt:recipe.resolved_negative_prompt,
    seed:recipe.seed,denoise:recipe.denoise,width,height,cfg,steps,horizontal_angle,vertical_angle,
    zoom,composition_preset,prompt_override,
    reference_image_paths:params.linked_reference_paths ?? recipe.reference_paths,
    extra_params:{loras,checkpoint_override,megapixels}
  };
}
async function storyboard(command,args,call,submit,preflight,refuse,{cancelUnsent,mediaVersion}={}) {
  const {project_id,scene_id,shot_id,asset_id} = args;
  if (!project_id) throw Error('Missing project_id');
  await call('get_project',{project_id});
  const getShot = () => call('get_shot',{project_id,path:{shot_id}});
  const update = (id,body) => call('update_shot',{project_id,path:{shot_id:id},body});
  if (command==='shot' || command==='clip') {
    const body = {...args.body};
    if (!body.prompt?.trim()) throw Error('Missing prompt');
    const scene = scene_id ? await call('get_scene',{project_id,path:{scene_id}}) : null;
    const shots = scene_id ? await call('list_shots',{project_id,query:{scene_id}}) : [];
    const first = !shots.length;
    const create = {
      name:args.name || body.prompt.slice(0,40), description:body.prompt, scene_id,
      hidden:command==='clip' && !scene
    };
    let target=shot_id;
    if (target && scene_id) {
      const own=(await getShot()).scene_id;
      if (own && own!==scene_id) throw Error('This shot belongs to another scene');
    }
    if (command==='shot') {
      create.shot_type=args.shot_type || (first ? 'establishing' : 'subsequent');
      body.width ??= 1344;
      body.height ??= 768;
      if (first && create.shot_type==='establishing') {
        body.prompt=['wide establishing shot',args.style,body.prompt].filter(Boolean).join('. ');
      }
    } else {
      const options=args.direction ?? {};
      body.prompt=[options.style,options.framing,options.lens,options.lighting,options.composition,body.prompt]
        .filter(Boolean).join('. ');
      body.extra_params={megapixels:0.4,...body.extra_params};
      if (target && !args.continue_from && ['i2v','ia2v'].includes(body.mode) && !body.first_frame_path) {
        body.first_frame_path=(await getShot()).frame_image_path;
        if (!body.first_frame_path) throw Error('Shot has no frame for image-to-video');
      }
    }
    const operation = command === 'shot' ? 'generate_shot_frame' : 'generate_shot_video';
    const continuation = command === 'clip' ? args.continue_from : null;
    let earlier;
    let selected;
    if (continuation) {
      earlier = await call('get_shot', { project_id, path: { shot_id: continuation } });
      selected = earlier.video_takes?.find((take) => take.selected ||
        (earlier.video_clip_path && take.path === earlier.video_clip_path));
      if (!selected) refuse('generation.no_selected_take', 'The earlier shot has no selected take', { shot_id: continuation });
      body.mode ??= 'i2v';
      body.skip_continuity = true;
      // The studio adds this reference itself only when it also picks the source frame.
      const sceneId = target ? (await getShot()).scene_id : scene_id;
      const establishing = sceneId && (sceneId === scene?.id ? scene
        : await call('get_scene', { project_id, path: { scene_id: sceneId } })).establishing_frame_path;
      if (establishing) body.reference_image_paths = [...new Set([establishing, ...(body.reference_image_paths ?? [])])];
    }
    let permit;
    if (!target || continuation) {
      permit = await preflight(operation, { project_id, body: { ...body, shot_id: target ?? 'new-shot' } },
        { startingShot: !target, sceneId: scene_id, continuation });
    }
    try {
      if (selected) {
        const before = await mediaVersion(earlier.last_frame_path);
        await call('select_video_take', { project_id, query: { shot_id: continuation, take_id: selected.id } },
          { outsidePlan: true });
        const { last_frame_path: frame } = await call('get_shot', { project_id, path: { shot_id: continuation } });
        const version = await mediaVersion(frame);
        // An unchanged file may still be the last frame of a rejected take.
        if (!version || (frame === earlier.last_frame_path && version === before)) {
          refuse('generation.no_file', 'The studio did not extract the selected take’s last frame', { shot_id: continuation }, 1);
        }
        body.first_frame_path = frame;
      }
      if (!target) {
        const created=await call('create_shot',{project_id,body:create});
        target=created.id;
        process.stderr.write(JSON.stringify({project_id,shot_id:target})+'\n');
      }
      return await submit(operation, { project_id, body: { ...body, shot_id: target } }, permit);
    } catch (error) {
      cancelUnsent(permit);
      throw error;
    }
  }
  if (command==='regenerate') {
    const shot=await getShot();
    return submit('generate_shot_frame',{project_id,body:{...shotRecipe(shot),...args.body,shot_id}});
  }
  if (command==='duplicate') {
    const shot=await getShot();
    const {description,shot_type,assets,frame_image_path,generation_recipe,notes}=shot;
    const copy=await call('create_shot',{project_id,body:{
      name:args.name ?? shot.name+' (copy)', scene_id:shot.scene_id,description,shot_type,notes
    }});
    return update(copy.id,{assets,frame_image_path,generation_recipe,status:frame_image_path?'frame_generated':'draft'});
  }
  if (command==='breakdown') {
    const scene=await call('get_scene',{project_id,path:{scene_id}});
    const rows=scene.script_breakdown ?? [];
    if (!Array.isArray(args.indices) || !args.indices.length) return rows;
    if (new Set(args.indices).size!==args.indices.length || args.indices.some(i=>!Number.isInteger(i)||!rows[i]))
      throw Error('Invalid breakdown indices');
    const existing=await call('list_shots',{project_id,query:{scene_id}});
    const shots=[];
    for (const index of args.indices) {
      const {name,description,shot_type}=rows[index];
      const found=existing.find(s=>s.name===name && s.description===description);
      if (found) shots.push(found);
      else shots.push(await call('create_shot',{project_id,body:{scene_id,name,description,shot_type}}));
    }
    return shots;
  }
  if (command==='link') {
    const asset=await call('get_asset',{project_id,path:{asset_id}});
    if (!args.remove && !asset.primary_image) throw Error('Assign an image to the asset before linking it');
    const {retention='fully_preserved'}=args;
    if (!['fully_preserved','partially_preserved','attribute_transfer','weak_reference'].includes(retention))
      throw Error('Invalid retention');
    const ref={asset_id,asset_name:asset.name,asset_type:asset.type,image_path:asset.primary_image,retention};
    if (shot_id) {
      const shot=await getShot();
      const assets=(shot.assets ?? []).filter(a=>a.asset_id!==asset_id);
      if (!args.remove) assets.push(ref);
      return update(shot_id,{assets});
    }
    const scene=await call('get_scene',{project_id,path:{scene_id}});
    if (args.remove) return call('remove_reference_asset',{project_id,path:{scene_id,asset_id}});
    if (scene.reference_assets?.some(a=>a.asset_id===asset_id))
      return call('update_reference_asset_retention',{project_id,path:{scene_id,asset_id},body:{retention}});
    return call('add_reference_asset',{project_id,path:{scene_id},body:ref});
  }
  if (command==='overview') {
    const [project,scenes,shots,assets,images,videos,audio,timeline,previs,renders]=await Promise.all(
      ['get_project','list_scenes','list_shots','list_assets','list_images','list_videos','list_audio_files',
        'get_timeline','get_previs_scene','list_renders'].map(name=>call(name,{project_id})));
    return {project,scenes,shots,assets,images,videos,audio,timeline,previs,renders};
  }
}
module.exports = {storyboard};